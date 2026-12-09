/**
 * Parent push (FCM) — extension, not in contract v2.
 * Every test uses an injected fake messaging client; nothing calls Firebase.
 */
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import jwt from "jsonwebtoken";
import { NextFunction, Request, Response } from "express";
import type { Message } from "firebase-admin/messaging";
import { env } from "../../../src/config/env";
import { AppError, UnauthorizedError } from "../../../src/core/errors/app-error";
import { validate } from "../../../src/core/middlewares/validate.middleware";
import { prisma } from "../../../src/prisma/client";
import { authRepository } from "../../../src/modules/auth/auth.repository";
import { authService } from "../../../src/modules/auth/auth.service";
import { driverAppRepository } from "../../../src/modules/drivers/driver-app.repository";
import { driverAppService } from "../../../src/modules/drivers/driver-app.service";
import { PushMessagingClient, PushSendResult } from "../../../src/services/notifications/fcm-client";
import { registerParentDevice } from "../../../src/modules/parents/parent-devices";
import { createParentNotifications } from "../../../src/services/notifications/parent-notifications";
import { parentsRepository } from "../../../src/modules/parents/parents.repository";
import {
  parentLoginSchema,
  parentLogoutSchema,
  parentSignupSchema,
  registerDeviceSchema,
} from "../../../src/modules/parents/parents.schema";
import { parentsService } from "../../../src/modules/parents/parents.service";
import {
  NEVER,
  PushDb,
  PushDispatcher,
  backoffDelayMs,
  cleanupOldPushDeliveries,
  setActivePushDispatcher,
} from "../../../src/services/notifications/push-dispatcher";
import { buildPushMessage } from "../../../src/services/notifications/push-payload";
import { trackingRepository } from "../../../src/modules/tracking/tracking.repository";
import { trackingService } from "../../../src/modules/tracking/tracking.service";
import { parentAuthController } from "../../../src/panels/parent/controllers/auth.controller";

// ── in-memory fakes ─────────────────────────────────────────────────────────

const tick = () => new Promise<void>((r) => setImmediate(r));

type Where = Record<string, unknown>;
function matches(row: Record<string, unknown>, where: Where): boolean {
  for (const [key, cond] of Object.entries(where)) {
    const value = row[key] as never;
    if (cond instanceof Date) {
      if (!(value as unknown instanceof Date) || (value as Date).getTime() !== cond.getTime()) return false;
    } else if (cond !== null && typeof cond === "object") {
      const c = cond as { in?: unknown[]; lte?: Date; lt?: number | Date };
      if (c.in && !c.in.includes(value)) return false;
      if (c.lte !== undefined && !(value <= (c.lte as never))) return false;
      if (c.lt !== undefined && !(value < (c.lt as never))) return false;
    } else if (value !== cond) {
      return false;
    }
  }
  return true;
}

interface DeliveryRow {
  id: string;
  notificationId: string;
  parentId: string;
  token: string;
  status: "pending" | "sending" | "sent" | "failed" | "skipped";
  attempts: number;
  nextAttemptAt: Date;
  sentAt: Date | null;
  lastError: string | null;
  createdAt: Date;
}

function makeNotification(id: string, alertType: "driverComing" | "arrived" | "stopUpdated") {
  return {
    id,
    alertType,
    studentId: "s1",
    runId: "run-1",
    tripId: "trip-1",
    pickupPointId: "p1",
    createdAt: new Date("2026-12-01T05:00:00Z"),
    student: { name: "Ahmed" },
    pickupPoint: { pickupPointName: "Gate 1", pickupPointNameAr: "البوابة 1" },
  };
}

function createFakePushDb(opts: {
  deliveries: DeliveryRow[];
  devices: Array<{ token: string; language: "ar" | "en"; parentId: string }>;
}) {
  const notifications = new Map<string, ReturnType<typeof makeNotification>>();
  const db = {
    notifications,
    deliveries: opts.deliveries,
    devices: opts.devices,
    parentPushDelivery: {
      async updateMany({ where, data }: { where: Where; data: Partial<DeliveryRow> }) {
        await tick();
        let count = 0;
        for (const row of db.deliveries) {
          if (matches(row as unknown as Record<string, unknown>, where)) {
            Object.assign(row, data);
            count++;
          }
        }
        return { count };
      },
      async findMany({ where, take }: { where: Where; take?: number }) {
        await tick();
        const rows = db.deliveries
          .filter((r) => matches(r as unknown as Record<string, unknown>, where))
          .slice(0, take ?? Infinity)
          .map((r) => ({ ...r, notification: notifications.get(r.notificationId)! }));
        return rows;
      },
      async deleteMany({ where }: { where: { createdAt: { lt: Date } } }) {
        const before = db.deliveries.length;
        db.deliveries = db.deliveries.filter((r) => !(r.createdAt < where.createdAt.lt));
        return { count: before - db.deliveries.length };
      },
    },
    parentDevice: {
      async findMany({ where }: { where: { token: { in: string[] } } }) {
        await tick();
        return db.devices.filter((d) => where.token.in.includes(d.token));
      },
      async deleteMany({ where }: { where: { token: string } }) {
        const before = db.devices.length;
        db.devices = db.devices.filter((d) => d.token !== where.token);
        return { count: before - db.devices.length };
      },
    },
    tripStudent: {
      async findMany() {
        return [
          {
            tripId: "trip-1",
            studentId: "s1",
            pickupPoint: { pickupPointName: "Main Street", pickupPointNameAr: "الشارع الرئيسي" },
          },
        ];
      },
    },
  };
  return db;
}

function delivery(id: string, notificationId: string, token: string, extra: Partial<DeliveryRow> = {}): DeliveryRow {
  return {
    id,
    notificationId,
    parentId: "par-A",
    token,
    status: "pending",
    attempts: 0,
    nextAttemptAt: new Date("2026-12-01T05:00:00Z"),
    sentAt: null,
    lastError: null,
    createdAt: new Date("2026-12-01T05:00:00Z"),
    ...extra,
  };
}

class FakeMessaging implements PushMessagingClient {
  sent: Message[] = [];
  calls = 0;
  constructor(private readonly respond: (m: Message) => PushSendResult = () => ({ success: true })) {}
  async sendEach(messages: Message[]): Promise<PushSendResult[]> {
    this.calls++;
    await tick();
    this.sent.push(...messages);
    return messages.map((m) => this.respond(m));
  }
}

const silentLogger = { info() {}, warn() {}, error() {} };
const NOW = new Date("2026-12-01T06:00:00Z");

function dispatcherFor(db: ReturnType<typeof createFakePushDb>, client: PushMessagingClient | null, clock = () => NOW) {
  return new PushDispatcher({
    db: db as unknown as PushDb,
    client,
    dryRun: false,
    maxAttempts: 3,
    now: clock,
    logger: silentLogger,
  });
}

// ── deliveries in the check-in transaction ──────────────────────────────────

describe("Push deliveries are created inside the check-in transaction", () => {
  function fakeTx(devices: Array<{ parentId: string; token: string }>) {
    const writes = { notifications: [] as Array<Record<string, unknown>>, deliveries: [] as Array<Record<string, unknown>> };
    const tx = {
      tripRunPickupPoint: { findMany: async () => [{ pickupPointId: "p1", order: 1 }] },
      tripStudent: {
        findMany: async () => [
          {
            studentId: "s1",
            pickupPointId: "p1",
            student: { parentLinks: [{ parentId: "par-A" }, { parentId: "par-B" }] },
          },
        ],
      },
      parentNotification: {
        createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
          writes.notifications.push(...data);
          return { count: data.length };
        },
      },
      parentDevice: {
        findMany: async ({ where }: { where: { parentId: { in: string[] } } }) =>
          devices.filter((d) => where.parentId.in.includes(d.parentId)),
      },
      parentPushDelivery: {
        createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
          writes.deliveries.push(...data);
          return { count: data.length };
        },
      },
    };
    return { tx, writes };
  }

  it("one pending delivery per device token, only for parents that have devices", async () => {
    const { tx, writes } = fakeTx([
      { parentId: "par-A", token: "tokA1" },
      { parentId: "par-A", token: "tokA2" },
    ]);
    await createParentNotifications(tx as never, {
      organizationId: "org-1",
      tripId: "trip-1",
      runId: "run-1",
      event: { kind: "arrive", stop: { pickupPointId: "p1", order: 1 } },
    });

    assert.equal(writes.notifications.length, 2); // par-A and par-B
    const notifA = writes.notifications.find((n) => n.parentId === "par-A")!;
    assert.deepEqual(
      writes.deliveries.map((d) => `${d.notificationId === notifA.id}|${d.parentId}|${d.token}|${d.status}`),
      ["true|par-A|tokA1|pending", "true|par-A|tokA2|pending"]
    );
  });

  it("no device → no delivery rows", async () => {
    const { tx, writes } = fakeTx([]);
    await createParentNotifications(tx as never, {
      organizationId: "org-1",
      tripId: "trip-1",
      runId: "run-1",
      event: { kind: "arrive", stop: { pickupPointId: "p1", order: 1 } },
    });
    assert.equal(writes.notifications.length, 2);
    assert.equal(writes.deliveries.length, 0);
  });
});

// ── check-ins: retries, disabled push, throwing client ──────────────────────

describe("Check-ins and the push dispatcher", () => {
  const origTx = prisma.$transaction;
  const saved = {
    findRunForUser: trackingRepository.findRunForUser,
    findApproachingStop: trackingRepository.findApproachingStop,
    findArrivedStop: trackingRepository.findArrivedStop,
    arriveStop: trackingRepository.arriveStop,
    completeStop: trackingRepository.completeStop,
    setNextStopApproaching: trackingRepository.setNextStopApproaching,
    findStudentsForStop: trackingRepository.findStudentsForStop,
    createAlert: trackingRepository.createAlert,
    findRunBasicForUser: driverAppRepository.findRunBasicForUser,
    findUserInProgressRun: driverAppRepository.findUserInProgressRun,
    startRunTransaction: driverAppRepository.startRunTransaction,
  };

  afterEach(async () => {
    prisma.$transaction = origTx;
    Object.assign(trackingRepository, {
      findRunForUser: saved.findRunForUser,
      findApproachingStop: saved.findApproachingStop,
      findArrivedStop: saved.findArrivedStop,
      arriveStop: saved.arriveStop,
      completeStop: saved.completeStop,
      setNextStopApproaching: saved.setNextStopApproaching,
      findStudentsForStop: saved.findStudentsForStop,
      createAlert: saved.createAlert,
    });
    Object.assign(driverAppRepository, {
      findRunBasicForUser: saved.findRunBasicForUser,
      findUserInProgressRun: saved.findUserInProgressRun,
      startRunTransaction: saved.startRunTransaction,
    });
    setActivePushDispatcher(null);
  });

  function stubStopMachine(deliveryWrites: Array<Record<string, unknown>>) {
    let stop: "approaching" | "arrived" | "completed" = "approaching";
    prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        tripRunPickupPoint: { findMany: async () => [{ pickupPointId: "p1", order: 1 }] },
        tripStudent: {
          findMany: async () => [
            { studentId: "s1", pickupPointId: "p1", student: { parentLinks: [{ parentId: "par-A" }] } },
          ],
        },
        parentNotification: { createMany: async ({ data }: { data: unknown[] }) => ({ count: data.length }) },
        parentDevice: { findMany: async () => [{ parentId: "par-A", token: "tokA" }] },
        parentPushDelivery: {
          createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
            deliveryWrites.push(...data);
            return { count: data.length };
          },
        },
      })) as typeof prisma.$transaction;
    trackingRepository.findRunForUser = (async () => ({
      id: "run-1",
      status: "inProgress",
      tripId: "trip-1",
      organizationId: "org-1",
    })) as unknown as typeof trackingRepository.findRunForUser;
    trackingRepository.findApproachingStop = (async () =>
      stop === "approaching" ? { id: "r1", pickupPointId: "p1", order: 1 } : null) as unknown as typeof trackingRepository.findApproachingStop;
    trackingRepository.findArrivedStop = (async () =>
      stop === "arrived" ? { id: "r1", pickupPointId: "p1", order: 1 } : null) as unknown as typeof trackingRepository.findArrivedStop;
    trackingRepository.arriveStop = (async () => {
      if (stop !== "approaching") return 0;
      stop = "arrived";
      return 1;
    }) as unknown as typeof trackingRepository.arriveStop;
    trackingRepository.completeStop = (async () => {
      if (stop !== "arrived") return 0;
      stop = "completed";
      return 1;
    }) as unknown as typeof trackingRepository.completeStop;
    trackingRepository.setNextStopApproaching = (async () => null) as unknown as typeof trackingRepository.setNextStopApproaching;
    trackingRepository.findStudentsForStop = (async () => []) as unknown as typeof trackingRepository.findStudentsForStop;
    trackingRepository.createAlert = (async () => "al-1") as unknown as typeof trackingRepository.createAlert;
  }

  it("a retried check-in (409) never duplicates delivery rows", async () => {
    const deliveryWrites: Array<Record<string, unknown>> = [];
    stubStopMachine(deliveryWrites);

    const results = await Promise.allSettled([
      trackingService.arriveStop("org-1", "drv-1", "run-1", "p1"),
      trackingService.arriveStop("org-1", "drv-1", "run-1", "p1"),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(deliveryWrites.length, 1);
  });

  it("a throwing FCM client (and failing outbox) never fails start / arrive / complete", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);

    const throwingDb = new Proxy(
      {},
      {
        get: () =>
          new Proxy(
            {},
            { get: () => async () => { throw new Error("db down"); } }
          ),
      }
    );
    const throwingClient: PushMessagingClient = {
      sendEach: async () => {
        throw new Error("FCM exploded");
      },
    };
    const dispatcher = new PushDispatcher({
      db: throwingDb as PushDb,
      client: throwingClient,
      dryRun: false,
      maxAttempts: 3,
      logger: silentLogger,
    });
    setActivePushDispatcher(dispatcher);

    stubStopMachine([]);
    driverAppRepository.findRunBasicForUser = (async () => ({ id: "run-1", status: "notStarted" })) as unknown as typeof driverAppRepository.findRunBasicForUser;
    driverAppRepository.findUserInProgressRun = (async () => null) as unknown as typeof driverAppRepository.findUserInProgressRun;
    driverAppRepository.startRunTransaction = (async () => ({ started: true, currentPickupPointId: "p1" })) as unknown as typeof driverAppRepository.startRunTransaction;

    const started = await driverAppService.startTrip("org-1", "drv-1", "run-1");
    assert.equal(started.status, "inProgress");
    const arrived = await trackingService.arriveStop("org-1", "drv-1", "run-1", "p1");
    assert.equal(arrived.status, "arrived");
    const completed = await trackingService.completeStop("org-1", "drv-1", "run-1", "p1");
    assert.equal(completed.completedPickupPointId, "p1");

    await dispatcher.stop();
    await tick();
    process.off("unhandledRejection", onUnhandled);
    assert.deepEqual(unhandled, []);
  });

  it("push disabled: the check-in succeeds and pending deliveries become skipped", async () => {
    const db = createFakePushDb({ deliveries: [delivery("d1", "n1", "tokA")], devices: [] });
    db.notifications.set("n1", makeNotification("n1", "arrived"));
    const dispatcher = dispatcherFor(db, null);
    setActivePushDispatcher(dispatcher);
    stubStopMachine([]);

    const arrived = await trackingService.arriveStop("org-1", "drv-1", "run-1", "p1");
    assert.equal(arrived.status, "arrived");
    await dispatcher.stop();
    assert.equal(db.deliveries[0]!.status, "skipped");
    assert.equal(db.deliveries[0]!.lastError, "push disabled");
  });
});

// ── dispatcher ──────────────────────────────────────────────────────────────

describe("Push dispatcher", () => {
  it("success → sent + sentAt", async () => {
    const db = createFakePushDb({ deliveries: [delivery("d1", "n1", "tokA")], devices: [{ token: "tokA", language: "ar", parentId: "par-A" }] });
    db.notifications.set("n1", makeNotification("n1", "arrived"));
    const client = new FakeMessaging();
    const stats = await dispatcherFor(db, client).runOnce();
    assert.equal(stats.sent, 1);
    assert.equal(db.deliveries[0]!.status, "sent");
    assert.deepEqual(db.deliveries[0]!.sentAt, NOW);
  });

  it("two concurrent runs claim each row once (sent exactly once)", async () => {
    const db = createFakePushDb({
      deliveries: [delivery("d1", "n1", "tokA"), delivery("d2", "n2", "tokA")],
      devices: [{ token: "tokA", language: "en", parentId: "par-A" }],
    });
    db.notifications.set("n1", makeNotification("n1", "arrived"));
    db.notifications.set("n2", makeNotification("n2", "stopUpdated"));
    const client = new FakeMessaging();

    const [a, b] = await Promise.all([dispatcherFor(db, client).runOnce(), dispatcherFor(db, client).runOnce()]);
    assert.equal(a.claimed + b.claimed, 2);
    assert.equal(client.sent.length, 2);
    assert.deepEqual(
      client.sent.map((m) => (m as { data: Record<string, string> }).data.notificationId).sort(),
      ["n1", "n2"]
    );
    assert.ok(db.deliveries.every((d) => d.status === "sent"));
  });

  it("permanent error (UNREGISTERED) deletes the device and fails the delivery for good", async () => {
    const db = createFakePushDb({
      deliveries: [delivery("d1", "n1", "deadToken")],
      devices: [{ token: "deadToken", language: "ar", parentId: "par-A" }, { token: "other", language: "ar", parentId: "par-A" }],
    });
    db.notifications.set("n1", makeNotification("n1", "driverComing"));
    const client = new FakeMessaging(() => ({
      success: false,
      errorCode: "messaging/registration-token-not-registered",
      errorMessage: "Requested entity was not found.",
    }));
    const dispatcher = dispatcherFor(db, client);
    await dispatcher.runOnce();

    assert.deepEqual(db.devices.map((d) => d.token), ["other"]);
    const row = db.deliveries[0]!;
    assert.equal(row.status, "failed");
    assert.deepEqual(row.nextAttemptAt, NEVER);
    assert.match(row.lastError ?? "", /registration-token-not-registered/);

    // never claimed again
    await dispatcher.runOnce();
    assert.equal(client.calls, 1);
  });

  it("transient error retries with exponential backoff and stops at PUSH_MAX_ATTEMPTS", async () => {
    const db = createFakePushDb({ deliveries: [delivery("d1", "n1", "tokA")], devices: [{ token: "tokA", language: "ar", parentId: "par-A" }] });
    db.notifications.set("n1", makeNotification("n1", "arrived"));
    const client = new FakeMessaging(() => ({ success: false, errorCode: "messaging/unavailable", errorMessage: "tokA leaked?" }));
    let now = NOW;
    const dispatcher = dispatcherFor(db, client, () => now);
    const row = db.deliveries[0]!;

    await dispatcher.runOnce();
    assert.equal(row.status, "failed");
    assert.equal(row.attempts, 1);
    assert.equal(row.nextAttemptAt.getTime(), NOW.getTime() + backoffDelayMs(1));
    assert.ok(!(row.lastError ?? "").includes("tokA"), "lastError must not contain the token");

    // not due yet → not claimed
    await dispatcher.runOnce();
    assert.equal(client.calls, 1);

    now = new Date(row.nextAttemptAt.getTime());
    await dispatcher.runOnce();
    assert.equal(row.attempts, 2);
    assert.equal(row.nextAttemptAt.getTime(), now.getTime() + backoffDelayMs(2));
    assert.ok(backoffDelayMs(2) > backoffDelayMs(1));

    now = new Date(row.nextAttemptAt.getTime());
    await dispatcher.runOnce();
    assert.equal(row.attempts, 3);
    assert.equal(row.status, "failed");
    assert.deepEqual(row.nextAttemptAt, NEVER);

    now = new Date(now.getTime() + 24 * 3600 * 1000);
    await dispatcher.runOnce();
    assert.equal(client.calls, 3);
    // the device is kept on transient errors
    assert.equal(db.devices.length, 1);
  });

  it("a thrown sendEach (network) is transient for every row", async () => {
    const db = createFakePushDb({ deliveries: [delivery("d1", "n1", "tokA")], devices: [] });
    db.notifications.set("n1", makeNotification("n1", "arrived"));
    const client: PushMessagingClient = { sendEach: async () => { throw new Error("ECONNRESET"); } };
    const stats = await dispatcherFor(db, client).runOnce();
    assert.equal(stats.retried, 1);
    assert.equal(db.deliveries[0]!.status, "failed");
    assert.equal(db.deliveries[0]!.attempts, 1);
  });

  it("rows stuck in sending past the 2-minute lease are requeued and sent", async () => {
    const db = createFakePushDb({
      deliveries: [delivery("d1", "n1", "tokA", { status: "sending", nextAttemptAt: new Date(NOW.getTime() - 1) })],
      devices: [],
    });
    db.notifications.set("n1", makeNotification("n1", "arrived"));
    const client = new FakeMessaging();
    await dispatcherFor(db, client).runOnce();
    assert.equal(db.deliveries[0]!.status, "sent");

    // a fresh lease is not stolen
    const db2 = createFakePushDb({
      deliveries: [delivery("d2", "n1", "tokA", { status: "sending", nextAttemptAt: new Date(NOW.getTime() + 60_000) })],
      devices: [],
    });
    db2.notifications.set("n1", makeNotification("n1", "arrived"));
    const client2 = new FakeMessaging();
    await dispatcherFor(db2, client2).runOnce();
    assert.equal(client2.calls, 0);
    assert.equal(db2.deliveries[0]!.status, "sending");
  });

  it("a run that outlived its lease cannot overwrite the outcome of the run that re-claimed the row", async () => {
    const db = createFakePushDb({
      deliveries: [delivery("d1", "n1", "tokA")],
      devices: [{ token: "tokA", language: "ar", parentId: "par-A" }],
    });
    db.notifications.set("n1", makeNotification("n1", "arrived"));

    // Run A claims at NOW and hangs in sendEach, then reports a transient failure.
    let releaseA!: () => void;
    const gate = new Promise<void>((r) => (releaseA = r));
    const slowClient: PushMessagingClient = {
      async sendEach(messages: Message[]) {
        await gate;
        return messages.map(() => ({ success: false, errorCode: "messaging/internal-error" }));
      },
    };
    const runA = dispatcherFor(db, slowClient).runOnce();
    while (db.deliveries[0]!.status !== "sending") await tick();

    // Run B (another server) starts 3 minutes later: the lease expired, it re-claims and sends.
    const later = new Date(NOW.getTime() + 3 * 60_000);
    const fast = new FakeMessaging();
    const b = await dispatcherFor(db, fast, () => later).runOnce();
    assert.equal(b.sent, 1);
    assert.equal(db.deliveries[0]!.status, "sent");

    releaseA();
    const a = await runA;
    assert.equal(a.claimed, 1);
    assert.equal(db.deliveries[0]!.status, "sent", "the late failure of run A changes nothing");
    assert.equal(db.deliveries[0]!.attempts, 0);
    assert.equal(fast.sent.length, 1);
  });

  it("cleanup deletes deliveries older than 30 days", async () => {
    const db = createFakePushDb({
      deliveries: [
        delivery("old", "n1", "t", { createdAt: new Date(NOW.getTime() - 31 * 86_400_000) }),
        delivery("new", "n1", "t", { createdAt: new Date(NOW.getTime() - 29 * 86_400_000) }),
      ],
      devices: [],
    });
    const removed = await cleanupOldPushDeliveries(db as never, NOW);
    assert.equal(removed, 1);
    assert.deepEqual(db.deliveries.map((d) => d.id), ["new"]);
  });
});

// ── payload ─────────────────────────────────────────────────────────────────

describe("Push payload", () => {
  const base = {
    token: "tok",
    notificationId: "n1",
    studentId: "s1",
    studentName: "Ahmed",
    tripId: "run-1",
    pickupPointId: "p2",
    createdAt: new Date("2026-12-01T05:22:00Z"),
    childStopName: "Main Street",
    childStopNameAr: "الشارع الرئيسي",
  };

  it("stopUpdated is a data-only silent push", () => {
    const m = buildPushMessage({ ...base, language: "en", alertType: "stopUpdated" }) as Record<string, any>;
    assert.equal(m.notification, undefined);
    assert.equal(m.android.priority, "high");
    assert.equal(m.android.notification, undefined);
    assert.deepEqual(m.apns.headers, { "apns-push-type": "background", "apns-priority": "5" });
    assert.equal(m.apns.payload.aps.contentAvailable, true);
    assert.equal(m.apns.payload.aps.sound, undefined);
    assert.deepEqual(m.data, {
      notificationId: "n1",
      alertType: "stopUpdated",
      studentId: "s1",
      tripId: "run-1",
      pickupPointId: "p2",
      referenceId: "",
      createdAt: "2026-12-01T05:22:00.000Z",
    });
    for (const v of Object.values(m.data)) assert.equal(typeof v, "string");
  });

  it("driverComing and arrived are visible with default sound", () => {
    for (const alertType of ["driverComing", "arrived"] as const) {
      const m = buildPushMessage({ ...base, language: "en", alertType }) as Record<string, any>;
      assert.ok(m.notification.title && m.notification.body);
      assert.equal(m.android.priority, "high");
      assert.equal(m.android.notification.sound, "default");
      assert.equal(m.apns.payload.aps.sound, "default");
      assert.equal(m.data.alertType, alertType);
    }
  });

  it("language picks the text and the stop name (ar default)", () => {
    const en = buildPushMessage({ ...base, language: "en", alertType: "arrived" }) as Record<string, any>;
    assert.match(en.notification.body, /Ahmed/);
    assert.match(en.notification.body, /Main Street/);

    const ar = buildPushMessage({ ...base, language: null, alertType: "driverComing" }) as Record<string, any>;
    assert.match(ar.notification.body, /Ahmed/);
    assert.match(ar.notification.body, /الشارع الرئيسي/);
    assert.notEqual(ar.notification.title, en.notification.title);
  });
});

// ── devices: PUT /devices, logout, login, signup ────────────────────────────

/** In-memory parent_devices with an upsert keyed by token. */
function fakeDeviceStore() {
  const rows = new Map<string, { parentId: string; token: string; platform: string; language: string }>();
  const delegate = {
    rows,
    upsertCalls: 0,
    async upsert(args: {
      where: { token: string };
      create: { parentId: string; token: string; platform: string; language: string };
      update: { parentId: string; platform: string; language?: string };
    }) {
      delegate.upsertCalls++;
      // lastSeenAt is a timestamp; the fake keeps only the fields the tests compare.
      const { lastSeenAt: _c, ...create } = args.create as typeof args.create & { lastSeenAt?: Date };
      const { lastSeenAt: _u, ...update } = args.update as typeof args.update & { lastSeenAt?: Date };
      const existing = rows.get(args.where.token);
      if (existing) Object.assign(existing, update);
      else rows.set(args.where.token, { ...create });
      return rows.get(args.where.token);
    },
    async deleteMany({ where }: { where: { parentId: string; token: string } }) {
      const row = rows.get(where.token);
      if (row && row.parentId === where.parentId) {
        rows.delete(where.token);
        return { count: 1 };
      }
      return { count: 0 };
    },
  };
  return delegate;
}

async function runValidate(schema: Parameters<typeof validate>[0], body: unknown) {
  const req = { body, query: {}, params: {} } as unknown as Request;
  let error: unknown;
  let passed = false;
  validate(schema)(req, {} as Response, ((err?: unknown) => {
    if (err) error = err;
    else passed = true;
  }) as NextFunction);
  return { req, error, passed };
}

describe("Parent devices", () => {
  const originalDevice = prisma.parentDevice;
  const origFindParentByPhone = authRepository.findParentByPhone;
  const origRevoke = authRepository.revokeToken;
  const origRepo = { ...parentsRepository };
  const origTx = prisma.$transaction;

  afterEach(() => {
    Object.defineProperty(prisma, "parentDevice", { value: originalDevice, configurable: true });
    authRepository.findParentByPhone = origFindParentByPhone;
    authRepository.revokeToken = origRevoke;
    Object.assign(parentsRepository, origRepo);
    prisma.$transaction = origTx;
  });

  function useDeviceStore() {
    const store = fakeDeviceStore();
    Object.defineProperty(prisma, "parentDevice", { value: store, configurable: true });
    return store;
  }

  it("PUT /devices: validation (400 on invalid body)", async () => {
    for (const body of [{}, { token: "t" }, { token: "t", platform: "web" }, { token: "t", platform: "ios", language: "fr" }]) {
      const { error } = await runValidate({ body: registerDeviceSchema }, body);
      assert.ok(error instanceof AppError && error.statusCode === 400, JSON.stringify(body));
    }
    const ok = await runValidate({ body: registerDeviceSchema }, { token: "t", platform: "ios" });
    assert.equal(ok.passed, true);
  });

  it("PUT /devices: upsert by token, then the same token moves to another parent", async () => {
    const store = useDeviceStore();
    assert.deepEqual(await parentsService.registerDevice("par-A", { token: "tok1", platform: "android" }), {});
    assert.deepEqual(store.rows.get("tok1"), { parentId: "par-A", token: "tok1", platform: "android", language: "ar" });

    await parentsService.registerDevice("par-A", { token: "tok1", platform: "android", language: "en" });
    assert.equal(store.rows.size, 1);
    assert.equal(store.rows.get("tok1")!.language, "en");

    await parentsService.registerDevice("par-B", { token: "tok1", platform: "ios" });
    assert.equal(store.rows.size, 1);
    assert.equal(store.rows.get("tok1")!.parentId, "par-B");
    assert.equal(store.rows.get("tok1")!.language, "en"); // omitted → unchanged
  });

  it("logout with fcmToken removes only this parent's device; logout with no body still works", async () => {
    const store = useDeviceStore();
    await registerParentDevice(prisma, "par-A", { token: "tokA", platform: "android" });
    await registerParentDevice(prisma, "par-B", { token: "tokB", platform: "ios" });
    authRepository.revokeToken = (async () => ({})) as unknown as typeof authRepository.revokeToken;

    async function logout(parentId: string, body: unknown) {
      const { req, error } = await runValidate({ body: parentLogoutSchema }, body);
      assert.equal(error, undefined);
      req.user = { id: parentId, panel: "parent", organizationId: null, jti: "j", exp: undefined, isFullAccess: false, permissions: [] };
      let sent: unknown;
      const res = { status: () => res, json: (b: unknown) => { sent = b; return res; } } as unknown as Response;
      let nextErr: unknown;
      await parentAuthController.logout(req, res, ((e?: unknown) => { nextErr = e; }) as NextFunction);
      assert.equal(nextErr, undefined);
      return sent;
    }

    // Parent A tries to remove B's token → B's device untouched
    assert.deepEqual(await logout("par-A", { fcmToken: "tokB" }), { message: "success", data: {} });
    assert.ok(store.rows.has("tokB"));

    assert.deepEqual(await logout("par-A", { fcmToken: "tokA" }), { message: "success", data: {} });
    assert.ok(!store.rows.has("tokA"));

    assert.deepEqual(await logout("par-B", undefined), { message: "success", data: {} });
    assert.ok(store.rows.has("tokB"));
  });

  it("login/signup: fcmToken without platform → 400 on platform; bad values → 400", async () => {
    const login = await runValidate({ body: parentLoginSchema }, { phone: "+20", password: "x", fcmToken: "tok" });
    assert.ok(login.error instanceof AppError && login.error.statusCode === 400);
    assert.ok(login.error.errors.some((e) => e.field === "platform"));

    const signup = await runValidate(
      { body: parentSignupSchema },
      { name: "A", phone: "+20", password: "123456", studentCodes: ["STU-1"], fcmToken: "tok" }
    );
    assert.ok(signup.error instanceof AppError && signup.error.errors.some((e) => e.field === "platform"));

    for (const extra of [{ fcmToken: "tok", platform: "web" }, { fcmToken: "tok", platform: "ios", language: "fr" }]) {
      const r = await runValidate({ body: parentLoginSchema }, { phone: "+20", password: "x", ...extra });
      assert.ok(r.error instanceof AppError && r.error.statusCode === 400);
    }

    const plain = await runValidate({ body: parentLoginSchema }, { phone: "+20", password: "x" });
    assert.equal(plain.passed, true);
    assert.deepEqual(plain.req.body, { phone: "+20", password: "x" });
  });

  async function parentRow(id: string, phone: string, password: string) {
    const bcrypt = await import("bcryptjs");
    return { id, name: id, phone, image: null, password: await bcrypt.hash(password, 4), createdAt: new Date(), updatedAt: new Date() };
  }

  it("login with a token registers the device; without a token behaves as before; failed login registers nothing", async () => {
    const store = useDeviceStore();
    const a = await parentRow("par-A", "+201", "pass-A");
    authRepository.findParentByPhone = (async (phone: string) => (phone === "+201" ? a : null)) as unknown as typeof authRepository.findParentByPhone;

    const plain = await authService.loginParent({ phone: "+201", password: "pass-A" });
    assert.deepEqual(Object.keys(plain), ["user", "token"]);
    assert.deepEqual(plain.user, { id: "par-A", name: "par-A", phone: "+201", image: null });
    assert.equal(store.upsertCalls, 0);

    await assert.rejects(
      () => authService.loginParent({ phone: "+201", password: "wrong", fcmToken: "tokX", platform: "android" }),
      (err: unknown) => err instanceof UnauthorizedError
    );
    await assert.rejects(
      () => authService.loginParent({ phone: "+209", password: "pass-A", fcmToken: "tokX", platform: "android" }),
      (err: unknown) => err instanceof UnauthorizedError
    );
    assert.equal(store.upsertCalls, 0);
    assert.equal(store.rows.size, 0);

    const withToken = await authService.loginParent({ phone: "+201", password: "pass-A", fcmToken: "tokX", platform: "ios", language: "en" });
    assert.deepEqual(Object.keys(withToken), ["user", "token"]);
    assert.deepEqual(withToken.user, plain.user);
    assert.deepEqual(store.rows.get("tokX"), { parentId: "par-A", token: "tokX", platform: "ios", language: "en" });
    assert.equal((jwt.verify(withToken.token, env.JWT_SECRET) as { panel: string }).panel, "parent");
  });

  it("the same token moves from parent A to parent B on B's login", async () => {
    const store = useDeviceStore();
    const a = await parentRow("par-A", "+201", "pass-A");
    const b = await parentRow("par-B", "+202", "pass-B");
    authRepository.findParentByPhone = (async (phone: string) =>
      phone === "+201" ? a : phone === "+202" ? b : null) as unknown as typeof authRepository.findParentByPhone;

    await authService.loginParent({ phone: "+201", password: "pass-A", fcmToken: "shared", platform: "android" });
    assert.equal(store.rows.get("shared")!.parentId, "par-A");
    await authService.loginParent({ phone: "+202", password: "pass-B", fcmToken: "shared", platform: "android" });
    assert.equal(store.rows.size, 1);
    assert.equal(store.rows.get("shared")!.parentId, "par-B");
  });

  it("a device upsert failure never blocks login", async () => {
    Object.defineProperty(prisma, "parentDevice", {
      value: { upsert: async () => { throw new Error("db hiccup"); } },
      configurable: true,
    });
    const a = await parentRow("par-A", "+201", "pass-A");
    authRepository.findParentByPhone = (async () => a) as unknown as typeof authRepository.findParentByPhone;
    const origError = console.error;
    const logged: string[] = [];
    console.error = (msg: string) => { logged.push(String(msg)); };
    try {
      const out = await authService.loginParent({ phone: "+201", password: "pass-A", fcmToken: "abcdefghijklmnop-SECRET1", platform: "ios" });
      assert.equal(out.user.id, "par-A");
    } finally {
      console.error = origError;
    }
    assert.ok(logged.length > 0);
    assert.ok(logged.every((l) => !l.includes("abcdefghijklmnop")), "full token must never be logged");
  });

  /** Fake $transaction: writes are staged and committed only if fn resolves. */
  function fakeSignupTransaction(committed: Map<string, unknown>, opts: { phoneTaken?: boolean } = {}) {
    let txUsed = false;
    prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) => {
      const staged = fakeDeviceStore();
      const tx = {
        parent: {
          create: async ({ data }: { data: { name: string; phone: string } }) => {
            if (opts.phoneTaken) {
              throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
                code: "P2002",
                clientVersion: Prisma.prismaVersion.client,
              });
            }
            return { id: "par-new", name: data.name, phone: data.phone, image: null };
          },
        },
        parentDevice: staged,
      };
      txUsed = true;
      const result = await fn(tx);
      for (const [k, v] of staged.rows) committed.set(k, v);
      return result;
    }) as typeof prisma.$transaction;
    return { wasTxUsed: () => txUsed };
  }

  it("signup with a token registers it in the same transaction; response shape unchanged", async () => {
    const outside = useDeviceStore();
    const committed = new Map<string, unknown>();
    const tx = fakeSignupTransaction(committed);
    parentsRepository.findStudentsByCodes = (async () => [{ id: "s1", studentCode: "STU-1" }]) as unknown as typeof parentsRepository.findStudentsByCodes;
    parentsRepository.findByPhone = (async () => null) as unknown as typeof parentsRepository.findByPhone;

    const out = await parentsService.signup({
      name: "New",
      phone: "+203",
      password: "123456",
      studentCodes: ["STU-1"],
      fcmToken: "tokNew",
      platform: "android",
    });
    assert.deepEqual(Object.keys(out), ["user", "token"]);
    assert.deepEqual(out.user, { id: "par-new", name: "New", phone: "+203", image: null });
    assert.ok(tx.wasTxUsed());
    assert.deepEqual(committed.get("tokNew"), { parentId: "par-new", token: "tokNew", platform: "android", language: "ar" });
    assert.equal(outside.upsertCalls, 0, "the device must be written through the transaction client");
  });

  it("a failed signup (unknown code or duplicate phone) leaves no device behind", async () => {
    useDeviceStore();
    const committed = new Map<string, unknown>();
    const input = { name: "X", phone: "+204", password: "123456", studentCodes: ["STU-1"], fcmToken: "tokFail", platform: "ios" as const };

    // unknown code: 400 before anything is created
    fakeSignupTransaction(committed);
    parentsRepository.findStudentsByCodes = (async () => []) as unknown as typeof parentsRepository.findStudentsByCodes;
    await assert.rejects(() => parentsService.signup(input), (e: unknown) => e instanceof AppError && e.statusCode === 400);
    assert.equal(committed.size, 0);

    // duplicate phone found up front: 409
    parentsRepository.findStudentsByCodes = (async () => [{ id: "s1", studentCode: "STU-1" }]) as unknown as typeof parentsRepository.findStudentsByCodes;
    parentsRepository.findByPhone = (async () => ({ id: "par-x" })) as unknown as typeof parentsRepository.findByPhone;
    await assert.rejects(() => parentsService.signup(input), (e: unknown) => e instanceof AppError && e.statusCode === 409);
    assert.equal(committed.size, 0);

    // duplicate phone raced inside the transaction (P2002): rolled back, 409
    parentsRepository.findByPhone = (async () => null) as unknown as typeof parentsRepository.findByPhone;
    fakeSignupTransaction(committed, { phoneTaken: true });
    await assert.rejects(() => parentsService.signup(input), (e: unknown) => e instanceof AppError && e.statusCode === 409);
    assert.equal(committed.size, 0);
  });
});

describe("Push dispatcher: payment decision notifications (extension)", () => {
  it("sends paymentApproved with the paid plan's name (from the payment), no student, no trip", async () => {
    const db = createFakePushDb({ deliveries: [delivery("d1", "n-pay", "tokA")], devices: [{ token: "tokA", language: "en", parentId: "par-A" }] });
    db.notifications.set("n-pay", {
      id: "n-pay",
      alertType: "paymentApproved",
      studentId: null,
      runId: null,
      tripId: null,
      pickupPointId: null,
      referenceId: "pay-1",
      createdAt: new Date("2026-12-01T05:00:00Z"),
      student: null,
      pickupPoint: null,
    } as unknown as ReturnType<typeof makeNotification>);
    let paymentQueries = 0;
    (db as unknown as Record<string, unknown>).payment = {
      async findMany() {
        paymentQueries++;
        return [{ id: "pay-1", planName: "Pro", planNameAr: "برو" }];
      },
    };
    const client = new FakeMessaging();
    const stats = await dispatcherFor(db, client).runOnce();
    assert.equal(stats.claimed, 1);
    assert.equal(paymentQueries, 1);
    const m = client.sent[0] as unknown as { notification: { title: string; body: string }; data: Record<string, string> };
    assert.equal(m.notification.title, "Payment approved");
    assert.match(m.notification.body, /Pro/);
    assert.deepEqual([m.data.studentId, m.data.tripId, m.data.referenceId], ["", "", "pay-1"]);
    assert.equal(db.deliveries[0]!.status, "sent");
  });
});
