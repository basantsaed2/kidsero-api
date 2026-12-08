import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { spawnSync } from "node:child_process";
import jwt from "jsonwebtoken";
import { io as ioClient, Socket as ClientSocket } from "socket.io-client";
import { env } from "../../src/config/env";
import {
  noopRealtimePublisher,
  publishRealtime,
  setRealtimePublisher,
} from "../../src/core/events/realtime-events";
import { prisma } from "../../src/prisma/client";
import { tripRealtimeRepository } from "../../src/modules/realtime/trip-realtime.repository";
import { driverAppRepository } from "../../src/modules/drivers/driver-app.repository";
import { driverAppService } from "../../src/modules/drivers/driver-app.service";
import {
  createRealtimeServer,
  DRIVERS_ONLY_MESSAGE,
  PANEL_NOT_ALLOWED_MESSAGE,
  RealtimeServer,
  TOO_MANY_LOCATIONS_MESSAGE,
} from "../../src/realtime/socket-server";

/**
 * Contract v1.3 §0.10 (Socket.IO), Phase 4. A real Socket.IO server on an
 * ephemeral port with the real client library. The database is replaced by
 * in-memory stubs on the shared prisma client (auth) and on the realtime
 * repository (trips and audiences); nothing reaches MySQL.
 */

// ── fixtures ────────────────────────────────────────────────────────────────
const orgs: Record<string, "active" | "inActive"> = { o1: "active", o2: "active", o3: "inActive" };
const parents = new Set(["par1", "par2", "par3"]);
const drivers: Record<string, string> = { d1: "o1", d2: "o1", d9: "o2" };
const revoked = new Set<string>();
type Run = { id: string; tripId: string; organizationId: string; status: "notStarted" | "inProgress" | "finished" | "canceled"; users: string[] };
const runs: Record<string, Run> = {
  r1: { id: "r1", tripId: "t1", organizationId: "o1", status: "inProgress", users: ["d1"] },
  r2: { id: "r2", tripId: "t2", organizationId: "o1", status: "notStarted", users: ["d1"] },
  r9: { id: "r9", tripId: "t9", organizationId: "o2", status: "inProgress", users: ["d9"] },
};
/** Parents with an active includesTracking subscription, per trip (schedule) id. */
const trackingParents: Record<string, string[]> = { t1: ["par1"], t9: ["par3"] };

let jtiSeq = 0;
function token(sub: string, panel: string, organizationId?: string, opts: { expiresIn?: number; secret?: string } = {}) {
  const jti = `jti-${++jtiSeq}`;
  const t = jwt.sign({ sub, panel, jti, ...(organizationId ? { organizationId } : {}) }, opts.secret ?? env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: opts.expiresIn ?? 3600,
  });
  return { token: t, jti };
}

// ── prisma stubs (only what verifyAccessToken reads) ─────────────────────────
const STUBBED = ["revokedToken", "organization", "parent", "driver", "admin"] as const;
const originals: Record<string, PropertyDescriptor | undefined> = {};
function installAuthStubs() {
  const stubs: Record<string, unknown> = {
    revokedToken: { findUnique: async ({ where }: { where: { jti: string } }) => (revoked.has(where.jti) ? { id: "x" } : null) },
    organization: {
      findUnique: async ({ where }: { where: { id: string } }) => (orgs[where.id] ? { id: where.id, status: orgs[where.id] } : null),
    },
    parent: { findUnique: async ({ where }: { where: { id: string } }) => (parents.has(where.id) ? { id: where.id } : null) },
    driver: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const org = drivers[where.id];
        return org ? { id: where.id, organizationId: org, organization: { status: orgs[org] } } : null;
      },
    },
    admin: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string | null } }) =>
        where.id === "sa1" && where.organizationId === null ? { id: "sa1", role: { permissions: [] } } : null,
    },
  };
  for (const name of STUBBED) {
    originals[name] = Object.getOwnPropertyDescriptor(prisma, name);
    Object.defineProperty(prisma, name, { value: stubs[name], configurable: true, writable: true });
  }
}
function uninstallAuthStubs() {
  for (const name of STUBBED) {
    const d = originals[name];
    if (d) Object.defineProperty(prisma, name, d);
    else delete (prisma as unknown as Record<string, unknown>)[name];
  }
}

const origRepo = { ...tripRealtimeRepository };
const repoCalls: string[] = [];
function installRepoStubs() {
  Object.assign(tripRealtimeRepository, {
    findRun: async (id: string) => {
      repoCalls.push(`findRun:${id}`);
      const r = runs[id];
      return r ? { id: r.id, tripId: r.tripId, organizationId: r.organizationId, status: r.status } : null;
    },
    findRunForLocation: async (id: string, userId: string, organizationId: string) => {
      const r = runs[id];
      if (!r || r.organizationId !== organizationId || !r.users.includes(userId) || orgs[organizationId] !== "active") return null;
      return { id: r.id, tripId: r.tripId, organizationId: r.organizationId, status: r.status };
    },
    findCurrentStop: async () => ({ pickupPointId: "p2" }),
    findTrackingParentIds: async (tripId: string) => trackingParents[tripId] ?? [],
  });
}

// ── client helpers ──────────────────────────────────────────────────────────
let server: http.Server;
let realtime: RealtimeServer;
let url: string;
let clock = 1_000_000;
const clients: ClientSocket[] = [];

function connect(auth: Record<string, unknown> | undefined): ClientSocket {
  const s = ioClient(url, {
    path: "/socket.io",
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    ...(auth ? { auth } : {}),
  });
  clients.push(s);
  return s;
}

function connected(s: ClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    s.once("connect", () => resolve());
    s.once("connect_error", (err) => reject(err));
  });
}

async function join(auth: Record<string, unknown>): Promise<ClientSocket> {
  const s = connect(auth);
  await connected(s);
  return s;
}

function rejected(s: ClientSocket): Promise<Error & { data?: { status?: number } }> {
  return new Promise((resolve, reject) => {
    s.once("connect", () => reject(new Error("connected but should have been rejected")));
    s.once("connect_error", (err) => resolve(err as Error & { data?: { status?: number } }));
  });
}

function nextEvent<T = Record<string, unknown>>(s: ClientSocket, name: string, ms = 1000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${name} within ${ms} ms`)), ms);
    s.once(name, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Collects every event of these names; read the arrays after a short wait. */
function record(s: ClientSocket, names: string[]) {
  const got: Record<string, unknown[]> = Object.fromEntries(names.map((n) => [n, []]));
  for (const n of names) s.on(n, (p: unknown) => got[n]!.push(p));
  return got;
}

const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

function sendLocation(s: ClientSocket, payload: unknown): Promise<{ ok: boolean; message?: string }> {
  clock += 1000; // stay outside the 1-second window unless a test says otherwise
  return s.timeout(1000).emitWithAck("location:update", payload);
}

// ── tests ───────────────────────────────────────────────────────────────────
describe("Socket.IO live tracking (contract v1.3 §0.10)", () => {
  before(async () => {
    installAuthStubs();
    installRepoStubs();
    server = http.createServer();
    realtime = createRealtimeServer(server, { now: () => clock, handshakeLimit: 1000 });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await realtime.close();
    uninstallAuthStubs();
    Object.assign(tripRealtimeRepository, origRepo);
  });

  beforeEach(() => {
    setRealtimePublisher(realtime.publisher);
    repoCalls.length = 0;
  });

  afterEach(() => {
    setRealtimePublisher(noopRealtimePublisher);
    while (clients.length) clients.pop()!.disconnect();
  });

  describe("handshake (same rules as the HTTP auth)", () => {
    it("rejects a missing token, a bad signature, an expired token and a revoked token", async () => {
      const none = await rejected(connect(undefined));
      assert.equal(none.message, "Missing or invalid authorization token");
      assert.equal(none.data?.status, 401);

      const bad = await rejected(connect({ token: token("par1", "parent", undefined, { secret: "another-secret-123" }).token }));
      assert.equal(bad.message, "Invalid or expired token");

      const expired = await rejected(connect({ token: token("par1", "parent", undefined, { expiresIn: -10 }).token }));
      assert.equal(expired.message, "Invalid or expired token");

      const r = token("par1", "parent");
      revoked.add(r.jti);
      const rev = await rejected(connect({ token: r.token }));
      assert.equal(rev.message, "Token has been invalidated");
      assert.equal(rev.data?.status, 401);
    });

    it("rejects an inactive organization, a deleted account and the panels without live tracking", async () => {
      const inactive = await rejected(connect({ token: token("o3", "organization", "o3").token }));
      assert.equal(inactive.message, "Organization account is inactive");

      const gone = await rejected(connect({ token: token("par-deleted", "parent").token }));
      assert.equal(gone.message, "Parent account no longer exists");

      const sa = await rejected(connect({ token: token("sa1", "superadmin").token }));
      assert.equal(sa.message, PANEL_NOT_ALLOWED_MESSAGE);
      assert.equal(sa.data?.status, 403);
    });

    it("accepts 'Bearer <token>' and a raw token", async () => {
      await join({ token: `Bearer ${token("par1", "parent").token}` });
      await join({ token: token("d1", "driver", "o1").token });
    });
  });

  describe("rooms and isolation", () => {
    it("trip events reach the organization room and the listed parents only", async () => {
      const org1 = await join({ token: token("o1", "organization", "o1").token });
      const org2 = await join({ token: token("o2", "organization", "o2").token });
      const par1 = await join({ token: token("par1", "parent").token });
      const par2 = await join({ token: token("par2", "parent").token });
      const driver = await join({ token: token("d1", "driver", "o1").token });
      const others = [org2, par2, driver].map((s) => record(s, ["trip:status", "trip:location"]));

      const payload = {
        tripId: "r1",
        scheduleId: "t1",
        tripStatus: "inProgress" as const,
        currentPickupPointId: "p2",
        pickupPointId: "p2",
        pickupPointStatus: "arrived" as const,
      };
      const atOrg = nextEvent(org1, "trip:status");
      const atPar = nextEvent(par1, "trip:status");
      publishRealtime([{ name: "trip:status", organizationId: "o1", parentIds: ["par1"], payload }]);
      assert.deepEqual(await atOrg, payload);
      assert.deepEqual(await atPar, payload);
      await settle();
      for (const got of others) assert.deepEqual(got, { "trip:status": [], "trip:location": [] });
    });

    it("student:attendance and transfer:request go to the parent room only (no Pro plan needed)", async () => {
      const org1 = await join({ token: token("o1", "organization", "o1").token });
      const par1 = await join({ token: token("par1", "parent").token });
      const par2 = await join({ token: token("par2", "parent").token });
      const orgGot = record(org1, ["student:attendance", "transfer:request"]);
      const par1Got = record(par1, ["student:attendance", "transfer:request"]);

      const attendance = { studentId: "s2", tripId: "r1", scheduleId: "t1", rideType: "morning" as const, status: "absent" as const, markedAt: "2026-12-08T05:00:00.000Z" };
      const p = nextEvent(par2, "student:attendance");
      publishRealtime([{ name: "student:attendance", organizationId: "o1", parentIds: ["par2"], payload: attendance }]);
      assert.deepEqual(await p, attendance);

      const transfer = { id: "tr1", status: "pending" };
      const q = nextEvent(par2, "transfer:request");
      publishRealtime([{ name: "transfer:request", parentIds: ["par2"], payload: transfer }]);
      assert.deepEqual(await q, transfer);

      await settle();
      assert.deepEqual(orgGot, { "student:attendance": [], "transfer:request": [] });
      assert.deepEqual(par1Got, { "student:attendance": [], "transfer:request": [] });
    });

    it("a logout (session:revoked) disconnects every socket of that token only", async () => {
      const t = token("par1", "parent");
      const a = await join({ token: t.token });
      const b = await join({ token: t.token });
      const other = await join({ token: token("par1", "parent").token });
      const gone = Promise.all([a, b].map((s) => new Promise<string>((r) => s.once("disconnect", (reason) => r(reason)))));
      publishRealtime([{ name: "session:revoked", jti: t.jti }]);
      assert.deepEqual(await gone, ["io server disconnect", "io server disconnect"]);
      await settle();
      assert.equal(other.connected, true);
    });
  });

  describe("location:update", () => {
    it("only drivers and coordinators; invalid body, foreign or unassigned trip, not inProgress → ok:false", async () => {
      const par1 = await join({ token: token("par1", "parent").token });
      assert.deepEqual(await sendLocation(par1, { tripId: "r1", lat: 1, lng: 1 }), { ok: false, message: DRIVERS_ONLY_MESSAGE });

      const d1 = await join({ token: token("d1", "driver", "o1").token });
      const bad = await sendLocation(d1, { tripId: "r1", lat: 91, lng: 1 });
      assert.equal(bad.ok, false);
      assert.match(bad.message!, /lat/);
      assert.equal((await sendLocation(d1, { tripId: "r1", lat: 1, lng: -181 })).ok, false);
      assert.equal((await sendLocation(d1, { tripId: "r1", lat: 1, lng: 1, extra: true })).ok, false);
      assert.deepEqual(await sendLocation(d1, { tripId: "r9", lat: 1, lng: 1 }), { ok: false, message: "Trip not found" });
      assert.deepEqual(await sendLocation(d1, { tripId: "r2", lat: 1, lng: 1 }), { ok: false, message: "Trip is not in progress" });

      const d2 = await join({ token: token("d2", "driver", "o1").token });
      assert.deepEqual(await sendLocation(d2, { tripId: "r1", lat: 1, lng: 1 }), { ok: false, message: "Trip not found" });
    });

    it("accepted → trip:location to the organization and to tracking parents only (the location is not stored)", async () => {
      const org1 = await join({ token: token("o1", "organization", "o1").token });
      const org2 = await join({ token: token("o2", "organization", "o2").token });
      const par1 = await join({ token: token("par1", "parent").token }); // tracking on t1
      const par2 = await join({ token: token("par2", "parent").token }); // no tracking
      const par3 = await join({ token: token("par3", "parent").token }); // tracking on another org's trip
      const others = [org2, par2, par3].map((s) => record(s, ["trip:location"]));
      const d1 = await join({ token: token("d1", "driver", "o1").token });

      const atOrg = nextEvent<{ tripId: string; scheduleId: string; lat: number; lng: number; recordedAt: string }>(org1, "trip:location");
      const atPar = nextEvent(par1, "trip:location");
      assert.deepEqual(await sendLocation(d1, { tripId: "r1", lat: 30.0561, lng: 31.3301 }), { ok: true });
      const ev = await atOrg;
      assert.deepEqual({ ...ev, recordedAt: undefined }, { tripId: "r1", scheduleId: "t1", lat: 30.0561, lng: 31.3301, recordedAt: undefined });
      assert.ok(!Number.isNaN(Date.parse(ev.recordedAt)));
      assert.deepEqual(await atPar, ev);
      await settle();
      for (const got of others) assert.deepEqual(got, { "trip:location": [] });
    });

    it("rate limit: at most one event per second per connection; extra events are dropped with a message", async () => {
      const org1 = await join({ token: token("o1", "organization", "o1").token });
      const got = record(org1, ["trip:location"]);
      const d1 = await join({ token: token("d1", "driver", "o1").token });

      assert.deepEqual(await sendLocation(d1, { tripId: "r1", lat: 1, lng: 1 }), { ok: true });
      clock += 999;
      assert.deepEqual(await d1.timeout(1000).emitWithAck("location:update", { tripId: "r1", lat: 2, lng: 2 }), {
        ok: false,
        message: TOO_MANY_LOCATIONS_MESSAGE,
      });
      clock += 1;
      assert.deepEqual(await d1.timeout(1000).emitWithAck("location:update", { tripId: "r1", lat: 3, lng: 3 }), { ok: true });

      // another connection has its own window
      const other = await join({ token: token("d1", "driver", "o1").token });
      assert.deepEqual(await other.timeout(1000).emitWithAck("location:update", { tripId: "r1", lat: 4, lng: 4 }), { ok: true });

      await settle();
      assert.deepEqual((got["trip:location"] as Array<{ lat: number }>).map((e) => e.lat).sort(), [1, 3, 4]);
    });
  });

  describe("trip:status from the business flow", () => {
    const origFind = driverAppRepository.findRunBasicForUser;
    const origEnd = driverAppRepository.endRunTransaction;
    afterEach(() => {
      driverAppRepository.findRunBasicForUser = origFind;
      driverAppRepository.endRunTransaction = origEnd;
      runs.r1!.status = "inProgress";
    });

    it("trip end → trip:status after the commit, with nulls for the stop; a failed end emits nothing", async () => {
      const org1 = await join({ token: token("o1", "organization", "o1").token });
      const par1 = await join({ token: token("par1", "parent").token });
      const par2 = await join({ token: token("par2", "parent").token });
      const orgGot = record(org1, ["trip:status"]);
      const par2Got = record(par2, ["trip:status"]);

      driverAppRepository.findRunBasicForUser = (async () => ({ id: "r1", status: "inProgress", tripId: "t1", trip: { rideType: "morning" } })) as never;

      // Failed transaction (conditional update matched nothing) → 409, no event.
      driverAppRepository.endRunTransaction = (async () => 0) as never;
      await assert.rejects(() => driverAppService.endTrip("o1", "d1", "r1"));
      await settle();
      assert.deepEqual(orgGot["trip:status"], []);
      assert.ok(!repoCalls.includes("findRun:r1"), "no audience query for a failed transaction");

      // Success.
      driverAppRepository.endRunTransaction = (async () => {
        runs.r1!.status = "finished";
        return 1;
      }) as never;
      const atPar = nextEvent(par1, "trip:status");
      await driverAppService.endTrip("o1", "d1", "r1");
      const ev = await atPar;
      assert.deepEqual(ev, {
        tripId: "r1",
        scheduleId: "t1",
        tripStatus: "finished",
        currentPickupPointId: "p2",
        pickupPointId: null,
        pickupPointStatus: null,
      });
      await settle();
      assert.equal(orgGot["trip:status"]!.length, 1);
      assert.deepEqual(par2Got["trip:status"], [], "a parent without tracking gets no trip:status");
    });

    it("the no-op publisher triggers no audience queries", async () => {
      setRealtimePublisher(noopRealtimePublisher);
      driverAppRepository.findRunBasicForUser = (async () => ({ id: "r1", status: "inProgress", tripId: "t1", trip: { rideType: "morning" } })) as never;
      driverAppRepository.endRunTransaction = (async () => 1) as never;
      await driverAppService.endTrip("o1", "d1", "r1");
      await settle(50);
      assert.deepEqual(repoCalls, []);
    });
  });
});

describe("SOCKET_ADAPTER", () => {
  it("any value other than memory stops the process at startup with a clear message", () => {
    const run = (value: string) =>
      spawnSync(process.execPath, ["--import", "tsx", "-e", "import('./src/config/env.ts').then(() => console.log('loaded'))"], {
        env: { ...process.env, SOCKET_ADAPTER: value, NODE_ENV: "test" },
        encoding: "utf8",
      });
    const redis = run("redis");
    assert.equal(redis.status, 1);
    assert.match(redis.stderr, /SOCKET_ADAPTER="redis" is not implemented yet/);

    const memory = run("memory");
    assert.equal(memory.status, 0, memory.stderr);
    assert.match(memory.stdout, /loaded/);
  });
});
