import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http, { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { Socket as NetSocket } from "node:net";
import express from "express";
import jwt from "jsonwebtoken";
import { io as ioClient, Socket as ClientSocket } from "socket.io-client";
import { env } from "../../src/config/env";
import {
  noopRealtimePublisher,
  publishRealtime,
  RealtimeEventPublisher,
  setRealtimePublisher,
} from "../../src/core/events/realtime-events";
import { prisma } from "../../src/prisma/client";
import { organizationsRepository } from "../../src/modules/organizations/organizations.repository";
import { organizationsService } from "../../src/modules/organizations/organizations.service";
import { expressClientIp } from "../../src/realtime/client-ip";
import { HandshakeLimiter } from "../../src/realtime/handshake-limiter";
import {
  createRealtimeServer,
  RealtimeServer,
  TOO_MANY_HANDSHAKES_MESSAGE,
} from "../../src/realtime/socket-server";

/**
 * Socket hardening follow-up: organization room permission, disconnect on
 * organization deactivation, handshake rate limit per IP, open sockets per
 * user. Real Socket.IO server + client; auth reads are stubbed on prisma.
 */

const orgs: Record<string, "active" | "inActive"> = { o1: "active", o2: "active" };
const admins: Record<string, { organizationId: string; permissions: Array<{ resource: string; actions: string[] }> }> = {
  aTrips: { organizationId: "o1", permissions: [{ resource: "trips", actions: ["view"] }] },
  aNoTrips: { organizationId: "o1", permissions: [{ resource: "students", actions: ["view"] }, { resource: "trips", actions: ["create"] }] },
};
const drivers: Record<string, string> = { d1: "o1", d2: "o2" };
const parents = new Set(["par1", "par2"]);

let seq = 0;
const token = (sub: string, panel: string, organizationId?: string) =>
  jwt.sign({ sub, panel, jti: `h-${++seq}`, ...(organizationId ? { organizationId } : {}) }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: 3600,
  });

const STUBBED = ["revokedToken", "organization", "parent", "driver", "admin"] as const;
const originals: Record<string, PropertyDescriptor | undefined> = {};
function installAuthStubs() {
  const stubs: Record<string, unknown> = {
    revokedToken: { findUnique: async () => null },
    organization: { findUnique: async ({ where }: { where: { id: string } }) => (orgs[where.id] ? { id: where.id, status: orgs[where.id] } : null) },
    parent: { findUnique: async ({ where }: { where: { id: string } }) => (parents.has(where.id) ? { id: where.id } : null) },
    driver: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        drivers[where.id] ? { id: where.id, organizationId: drivers[where.id], organization: { status: orgs[drivers[where.id]!] } } : null,
    },
    admin: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const a = admins[where.id];
        if (!a || a.organizationId !== where.organizationId) return null;
        return { id: where.id, organization: { status: orgs[a.organizationId] }, role: { permissions: a.permissions } };
      },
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

const clients: ClientSocket[] = [];
async function startServer(opts: Parameters<typeof createRealtimeServer>[1]) {
  const server = http.createServer();
  const realtime = createRealtimeServer(server, opts);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return { realtime, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
function open(url: string, tok: string): ClientSocket {
  const s = ioClient(url, { path: "/socket.io", transports: ["websocket"], reconnection: false, forceNew: true, auth: { token: tok } });
  clients.push(s);
  return s;
}
const joined = (s: ClientSocket) =>
  new Promise<ClientSocket>((resolve, reject) => {
    s.once("connect", () => resolve(s));
    s.once("connect_error", reject);
  });
const refused = (s: ClientSocket) =>
  new Promise<Error & { data?: { status?: number } }>((resolve, reject) => {
    s.once("connect", () => reject(new Error("connected")));
    s.once("connect_error", (e) => resolve(e as Error & { data?: { status?: number } }));
  });
const disconnected = (s: ClientSocket) => new Promise<string>((r) => s.once("disconnect", (reason) => r(reason)));
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
function record(s: ClientSocket, name: string) {
  const got: unknown[] = [];
  s.on(name, (p: unknown) => got.push(p));
  return got;
}

before(installAuthStubs);
after(uninstallAuthStubs);
afterEach(() => {
  setRealtimePublisher(noopRealtimePublisher);
  while (clients.length) clients.pop()!.disconnect();
});

describe("organization room: owner or trips view only (same rule as can('trips','view'))", () => {
  let rt: RealtimeServer;
  let url: string;
  before(async () => ({ realtime: rt, url } = await startServer({})));
  after(() => rt.close());

  it("owner and a sub-admin with trips view receive trip events; a sub-admin without it connects but receives nothing", async () => {
    setRealtimePublisher(rt.publisher);
    const owner = await joined(open(url, token("o1", "organization", "o1")));
    const withView = await joined(open(url, token("aTrips", "organization", "o1")));
    const without = await joined(open(url, token("aNoTrips", "organization", "o1")));
    const got = [owner, withView, without].map((s) => record(s, "trip:status"));

    publishRealtime([
      {
        name: "trip:status",
        organizationId: "o1",
        parentIds: [],
        payload: { tripId: "r1", scheduleId: "t1", tripStatus: "inProgress", currentPickupPointId: null, pickupPointId: null, pickupPointStatus: null },
      },
    ]);
    await settle();
    assert.deepEqual(got.map((g) => g.length), [1, 1, 0]);
    assert.equal(without.connected, true);
  });
});

describe("organization deactivation disconnects its sockets through the publisher", () => {
  let rt: RealtimeServer;
  let url: string;
  before(async () => ({ realtime: rt, url } = await startServer({})));
  after(() => rt.close());

  it("Socket.IO publisher: every socket of the organization (users of any role, drivers) closes; parents and other organizations stay", async () => {
    setRealtimePublisher(rt.publisher);
    const o1 = [
      await joined(open(url, token("o1", "organization", "o1"))),
      await joined(open(url, token("aNoTrips", "organization", "o1"))),
      await joined(open(url, token("d1", "driver", "o1"))),
    ];
    const stay = [
      await joined(open(url, token("o2", "organization", "o2"))),
      await joined(open(url, token("d2", "driver", "o2"))),
      await joined(open(url, token("par1", "parent"))),
    ];
    const reasons = Promise.all(o1.map(disconnected));
    rt.publisher.disconnectOrganization("o1");
    assert.deepEqual(await reasons, ["io server disconnect", "io server disconnect", "io server disconnect"]);
    await settle();
    assert.deepEqual(stay.map((s) => s.connected), [true, true, true]);
  });

  it("PUT organization: only an active → inActive change calls disconnectOrganization (after the update); the no-op default is safe", async () => {
    const calls: string[] = [];
    const order: string[] = [];
    const publisher: RealtimeEventPublisher = {
      publish: () => undefined,
      disconnectOrganization: (id) => {
        calls.push(id);
        order.push("disconnect");
      },
    };
    const orig = { ...organizationsRepository };
    const row = (status: "active" | "inActive") => ({
      id: "o1", name: "Org", nameAr: "منظمة", email: "o@x.com", phone: "1", address: "a", addressAr: "ا", logo: null,
      cityId: "c1", countryId: "k1", orgTypeId: "ot1", planId: null, orgCollectCash: false, status,
      cuttingDate: null, dueDuration: null, collectDate: null,
      city: { name: "C", nameAr: "C" }, country: { name: "K", nameAr: "K" }, orgType: { name: "T", nameAr: "T" }, plan: null,
    });
    let stored = row("active");
    Object.assign(organizationsRepository, {
      findById: async () => stored,
      findCityWithCountry: async () => ({ id: "c1", countryId: "k1" }),
      findGlobalSettings: async () => null,
      update: async (_id: string, data: { status?: "active" | "inActive" }) => {
        order.push("update");
        stored = row(data.status ?? stored.status);
        return stored;
      },
    });
    try {
      setRealtimePublisher(publisher);
      await organizationsService.update("o1", { status: "active" } as never);
      await organizationsService.update("o1", { name: "Org" } as never);
      assert.deepEqual(calls, []);
      const out = await organizationsService.update("o1", { status: "inActive" } as never);
      assert.equal(out.status, "inActive");
      assert.deepEqual(calls, ["o1"]);
      assert.deepEqual(order.slice(-2), ["update", "disconnect"], "disconnect runs after the update");
      await organizationsService.update("o1", { status: "inActive" } as never);
      assert.deepEqual(calls, ["o1"], "already inActive: nothing more");

      // Default publisher: a no-op, never throws.
      setRealtimePublisher(noopRealtimePublisher);
      stored = row("active");
      await organizationsService.update("o1", { status: "inActive" } as never);

      // A throwing transport never fails the request.
      setRealtimePublisher({ publish: () => undefined, disconnectOrganization: () => { throw new Error("boom"); } });
      stored = row("active");
      assert.equal((await organizationsService.update("o1", { status: "inActive" } as never)).status, "inActive");
    } finally {
      Object.assign(organizationsRepository, orig);
    }
  });
});

describe("handshake rate limit per IP", () => {
  let rt: RealtimeServer;
  let url: string;
  let clock = 0;
  before(async () => ({ realtime: rt, url } = await startServer({ handshakeLimit: 3, handshakeWindowMs: 60_000, now: () => clock })));
  after(() => rt.close());

  it("every attempt counts; above the limit → connect_error 429 before any token check; a new window allows again", async () => {
    await joined(open(url, token("par1", "parent")));
    const bad = await refused(open(url, "not-a-token"));
    assert.equal(bad.message, "Invalid or expired token");
    await joined(open(url, token("par2", "parent")));
    const limited = await refused(open(url, token("par1", "parent")));
    assert.equal(limited.message, TOO_MANY_HANDSHAKES_MESSAGE);
    assert.equal(limited.data?.status, 429);
    clock += 60_000;
    await joined(open(url, token("par1", "parent")));
  });

  it("HandshakeLimiter: per key, fixed window, expired windows pruned", () => {
    let t = 0;
    const l = new HandshakeLimiter(2, 1000, () => t);
    assert.deepEqual([l.take("a"), l.take("a"), l.take("a"), l.take("b")], [true, true, false, true]);
    t = 1000;
    assert.equal(l.take("a"), true);
    assert.equal(l.size, 1, "the expired window of b was pruned");
  });

  it("client IP follows the Express trust proxy rule (TRUST_PROXY)", () => {
    const req = (forwarded?: string) => {
      const socket = new NetSocket();
      Object.defineProperty(socket, "remoteAddress", { value: "10.0.0.5" });
      const r = new IncomingMessage(socket);
      if (forwarded) r.headers["x-forwarded-for"] = forwarded;
      return r;
    };
    const noTrust = express();
    assert.equal(expressClientIp(noTrust)(req("1.2.3.4")), "10.0.0.5", "X-Forwarded-For is ignored without trust proxy");
    const oneHop = express();
    oneHop.set("trust proxy", 1);
    assert.equal(expressClientIp(oneHop)(req("1.2.3.4")), "1.2.3.4");
    assert.equal(expressClientIp(oneHop)(req()), "10.0.0.5");
  });
});

describe("open sockets per user", () => {
  let rt: RealtimeServer;
  let url: string;
  before(async () => ({ realtime: rt, url } = await startServer({ maxSocketsPerUser: 2 })));
  after(() => rt.close());

  it("above the cap the OLDEST socket of that account is disconnected; other accounts are not affected", async () => {
    const parTok = () => token("par1", "parent");
    const first = await joined(open(url, parTok()));
    const second = await joined(open(url, parTok()));
    const other = await joined(open(url, token("par2", "parent")));
    const gone = disconnected(first);
    const third = await joined(open(url, parTok()));
    assert.equal(await gone, "io server disconnect");
    await settle();
    assert.deepEqual([second.connected, third.connected, other.connected], [true, true, true]);

    // the cap is per account, not per token: an organization user is counted apart
    const owner = await joined(open(url, token("o1", "organization", "o1")));
    await settle();
    assert.equal(owner.connected, true);
    assert.equal(second.connected, true);
  });
});
