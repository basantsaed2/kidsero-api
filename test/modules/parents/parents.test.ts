import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { NextFunction, Request, Response } from "express";
import { env } from "../../../src/config/env";
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../../src/core/errors/app-error";
import { authenticate } from "../../../src/core/middlewares/auth.middleware";
import { requirePanel } from "../../../src/core/middlewares/panel.middleware";
import { prisma } from "../../../src/prisma/client";
import { authRepository } from "../../../src/modules/auth/auth.repository";
import { authService } from "../../../src/modules/auth/auth.service";
import {
  createParentNotifications,
  planParentNotifications,
  StudentStop,
} from "../../../src/services/notifications/parent-notifications";
import { ParentTodayRun, parentsRepository } from "../../../src/modules/parents/parents.repository";
import { formatHomeTrip, parentsService } from "../../../src/modules/parents/parents.service";

// ── helpers ─────────────────────────────────────────────────────────────────

async function runGuards(token: string, panel: "parent" | "driver" | "organization" | "superadmin") {
  const req = { headers: { authorization: `Bearer ${token}` } } as Request;
  let error: unknown;
  let passed = false;
  for (const mw of [authenticate, requirePanel(panel)]) {
    let nextCalled = false;
    const next: NextFunction = (err?: unknown) => {
      if (err) error = err;
      else nextCalled = true;
    };
    await mw(req, {} as Response, next);
    if (error || !nextCalled) break;
    passed = mw !== authenticate;
  }
  return { req, error, passed };
}

function sign(payload: Record<string, unknown>) {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: "1h" });
}

function statusOf(err: unknown): number | undefined {
  return err instanceof AppError ? err.statusCode : undefined;
}

// ── notification rules ──────────────────────────────────────────────────────

describe("Parent notification rules (contract v2 §4.7)", () => {
  // 4 stops; children on stop 1 (c1), 2 (c2), 3 (c3), 4 (c4)
  const students: StudentStop[] = [
    { studentId: "c1", pickupPointId: "p1", stopOrder: 1 },
    { studentId: "c2", pickupPointId: "p2", stopOrder: 2 },
    { studentId: "c3", pickupPointId: "p3", stopOrder: 3 },
    { studentId: "c4", pickupPointId: "p4", stopOrder: 4 },
  ];

  it("start: driverComing only for children on stop order 1, with the child's stop", () => {
    const out = planParentNotifications(
      { kind: "start", firstStop: { pickupPointId: "p1", order: 1 } },
      students
    );
    assert.deepEqual(out, [{ studentId: "c1", alertType: "driverComing", pickupPointId: "p1" }]);
  });

  it("arrive at order k: arrived for stop k, driverComing for stop k+1 (previous stop id), stopUpdated for others", () => {
    const out = planParentNotifications(
      { kind: "arrive", stop: { pickupPointId: "p2", order: 2 } },
      students
    );
    assert.deepEqual(out, [
      { studentId: "c1", alertType: "stopUpdated", pickupPointId: "p2" },
      { studentId: "c2", alertType: "arrived", pickupPointId: "p2" },
      { studentId: "c3", alertType: "driverComing", pickupPointId: "p2" },
      { studentId: "c4", alertType: "stopUpdated", pickupPointId: "p2" },
    ]);
  });

  it("complete at order k: stopUpdated for every other child, nothing for the child's own stop (provisional)", () => {
    const out = planParentNotifications(
      { kind: "complete", stop: { pickupPointId: "p3", order: 3 } },
      students
    );
    assert.deepEqual(
      out.map((n) => `${n.studentId}:${n.alertType}:${n.pickupPointId}`),
      ["c1:stopUpdated:p3", "c2:stopUpdated:p3", "c4:stopUpdated:p3"]
    );
  });

  it("createParentNotifications: one row per linked parent, only students with a stop on the run, scoped to the trip's organization", async () => {
    let tripStudentWhere: unknown;
    const created: Array<Record<string, unknown>> = [];
    const tx = {
      tripRunPickupPoint: {
        findMany: async () => [
          { pickupPointId: "p1", order: 1 },
          { pickupPointId: "p2", order: 2 },
        ],
      },
      tripStudent: {
        findMany: async (args: { where: unknown }) => {
          tripStudentWhere = args.where;
          return [
            { studentId: "s1", pickupPointId: "p2", student: { parentLinks: [{ parentId: "A" }, { parentId: "B" }] } },
            // stop not on this run snapshot → ignored
            { studentId: "s2", pickupPointId: "p-removed", student: { parentLinks: [{ parentId: "C" }] } },
          ];
        },
      },
      // No parent devices in this test → no push deliveries.
      parentDevice: { findMany: async () => [] },
      parentPushDelivery: { createMany: async () => ({ count: 0 }) },
      parentNotification: {
        createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
          created.push(...data);
          return { count: data.length };
        },
      },
    };

    const count = await createParentNotifications(tx as never, {
      organizationId: "org-1",
      tripId: "trip-1",
      runId: "run-1",
      event: { kind: "arrive", stop: { pickupPointId: "p1", order: 1 } },
    });

    assert.equal(count, 2);
    assert.deepEqual(
      created.map((r) => `${r.parentId}|${r.studentId}|${r.alertType}|${r.pickupPointId}|${r.runId}|${r.tripId}`),
      ["A|s1|driverComing|p1|run-1|trip-1", "B|s1|driverComing|p1|run-1|trip-1"]
    );
    // Only students with a pickup point, riding with this organization (placed or subscribed, v1.7), with ≥1 linked parent.
    assert.deepEqual(tripStudentWhere, {
      tripId: "trip-1",
      pickupPointId: { not: null },
      student: {
        OR: [
          { organizationId: "org-1" },
          { abonehSubscriptions: { some: { organizationId: "org-1", status: "accepted" } } },
        ],
        parentLinks: { some: {} },
      },
    });
  });

  it("createParentNotifications: no linked students → no insert", async () => {
    let createCalled = false;
    const tx = {
      tripRunPickupPoint: { findMany: async () => [{ pickupPointId: "p1", order: 1 }] },
      tripStudent: { findMany: async () => [] },
      // No parent devices in this test → no push deliveries.
      parentDevice: { findMany: async () => [] },
      parentPushDelivery: { createMany: async () => ({ count: 0 }) },
      parentNotification: {
        createMany: async () => {
          createCalled = true;
          return { count: 0 };
        },
      },
    };
    const count = await createParentNotifications(tx as never, {
      organizationId: "org-1",
      tripId: "trip-1",
      runId: "run-1",
      event: { kind: "start", firstStop: { pickupPointId: "p1", order: 1 } },
    });
    assert.equal(count, 0);
    assert.equal(createCalled, false);
  });
});

// ── panel guards ────────────────────────────────────────────────────────────

describe("Parent panel guards", () => {
  const originalRevoked = prisma.revokedToken;
  const originalParent = prisma.parent;
  const originalDriver = prisma.driver;

  afterEach(() => {
    Object.defineProperty(prisma, "revokedToken", { value: originalRevoked, configurable: true });
    Object.defineProperty(prisma, "parent", { value: originalParent, configurable: true });
    Object.defineProperty(prisma, "driver", { value: originalDriver, configurable: true });
  });

  function stubAccounts(revoked = false) {
    Object.defineProperty(prisma, "revokedToken", {
      value: { findUnique: async () => (revoked ? { id: "rev" } : null) },
      configurable: true,
    });
    Object.defineProperty(prisma, "parent", {
      value: { findUnique: async () => ({ id: "par-1" }) },
      configurable: true,
    });
    Object.defineProperty(prisma, "driver", {
      value: {
        findUnique: async () => ({
          id: "drv-1",
          organizationId: "org-1",
          organization: { status: "active" },
        }),
      },
      configurable: true,
    });
  }

  it("a parent token passes requirePanel('parent') with no organization context", async () => {
    stubAccounts();
    const { req, error, passed } = await runGuards(sign({ sub: "par-1", panel: "parent", jti: "j1" }), "parent");
    assert.equal(error, undefined);
    assert.equal(passed, true);
    assert.equal(req.user?.panel, "parent");
    assert.equal(req.user?.organizationId, null);
  });

  it("a parent token is rejected (403) on every other panel", async () => {
    stubAccounts();
    for (const panel of ["driver", "organization", "superadmin"] as const) {
      const { error } = await runGuards(sign({ sub: "par-1", panel: "parent", jti: "j1" }), panel);
      assert.equal(statusOf(error), 403, panel);
    }
  });

  it("a driver token is rejected (403) on /api/parents", async () => {
    stubAccounts();
    const { error } = await runGuards(
      sign({ sub: "drv-1", panel: "driver", organizationId: "org-1", jti: "j2" }),
      "parent"
    );
    assert.equal(statusOf(error), 403);
  });

  it("a revoked parent token returns 401", async () => {
    stubAccounts(true);
    const { error } = await runGuards(sign({ sub: "par-1", panel: "parent", jti: "j3" }), "parent");
    assert.ok(error instanceof UnauthorizedError);
    assert.equal(statusOf(error), 401);
  });

  it("a parent token for a deleted parent returns 401", async () => {
    stubAccounts();
    Object.defineProperty(prisma, "parent", { value: { findUnique: async () => null }, configurable: true });
    const { error } = await runGuards(sign({ sub: "par-x", panel: "parent", jti: "j4" }), "parent");
    assert.equal(statusOf(error), 401);
  });

  it("logout revokes the parent token jti with panel 'parent'", async () => {
    const orig = authRepository.revokeToken;
    let captured: unknown[] = [];
    authRepository.revokeToken = (async (...args: unknown[]) => {
      captured = args;
      return {};
    }) as unknown as typeof authRepository.revokeToken;
    try {
      await authService.logoutParent("jti-9", 2_000_000_000);
      assert.equal(captured[0], "jti-9");
      assert.equal(captured[1], "parent");
    } finally {
      authRepository.revokeToken = orig;
    }
  });
});

// ── service ─────────────────────────────────────────────────────────────────

describe("Parent app service", () => {
  const orig = { ...parentsRepository };
  const origFindParentByPhone = authRepository.findParentByPhone;

  afterEach(() => {
    Object.assign(parentsRepository, orig);
    authRepository.findParentByPhone = origFindParentByPhone;
  });

  it("signup: unknown code → 400 with errors[].field = studentCodes", async () => {
    parentsRepository.findStudentsByCodes = (async () => [
      { id: "s1", studentCode: "STU-0001" },
    ]) as unknown as typeof parentsRepository.findStudentsByCodes;

    await assert.rejects(
      () =>
        parentsService.signup({
          name: "Hassan",
          phone: "+20100",
          password: "123456",
          studentCodes: ["STU-0001", "STU-9999"],
        }),
      (err: unknown) =>
        err instanceof BadRequestError &&
        (err.errors ?? []).some((e) => e.field === "studentCodes")
    );
  });

  it("signup: duplicate phone among parents → 409", async () => {
    parentsRepository.findStudentsByCodes = (async () => [
      { id: "s1", studentCode: "STU-0001" },
    ]) as unknown as typeof parentsRepository.findStudentsByCodes;
    parentsRepository.findByPhone = (async () => ({ id: "par-other" })) as unknown as typeof parentsRepository.findByPhone;

    await assert.rejects(
      () =>
        parentsService.signup({ name: "H", phone: "+20100", password: "123456", studentCodes: ["STU-0001"] }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("signup: creates the parent with the children (deduplicated) and returns the login shape", async () => {
    parentsRepository.findStudentsByCodes = (async () => [
      { id: "s1", studentCode: "STU-0001" },
      { id: "s2", studentCode: "STU-0002" },
    ]) as unknown as typeof parentsRepository.findStudentsByCodes;
    parentsRepository.findByPhone = (async () => null) as unknown as typeof parentsRepository.findByPhone;
    let createdWith: { studentIds: string[]; password: string } | undefined;
    parentsRepository.createWithChildren = (async (data: { studentIds: string[]; password: string; name: string; phone: string }) => {
      createdWith = data;
      return { id: "par-1", name: data.name, phone: data.phone, image: null, password: data.password, createdAt: new Date(), updatedAt: new Date() };
    }) as unknown as typeof parentsRepository.createWithChildren;

    const out = await parentsService.signup({
      name: "Hassan",
      phone: "+20100",
      password: "123456",
      studentCodes: ["STU-0001", "STU-0002", "STU-0001"],
    });

    assert.deepEqual(createdWith?.studentIds, ["s1", "s2"]);
    assert.notEqual(createdWith?.password, "123456");
    assert.deepEqual(out.user, { id: "par-1", name: "Hassan", phone: "+20100", image: null });
    const decoded = jwt.verify(out.token, env.JWT_SECRET) as { panel: string; sub: string; organizationId?: string };
    assert.equal(decoded.panel, "parent");
    assert.equal(decoded.sub, "par-1");
    assert.equal(decoded.organizationId, undefined);
  });

  it("login: the same generic 401 for an unknown phone and for a wrong password", async () => {
    const hash = await bcrypt.hash("right-pass", 4);
    authRepository.findParentByPhone = (async (phone: string) =>
      phone === "+20100"
        ? { id: "par-1", name: "H", phone, password: hash, image: null, createdAt: new Date(), updatedAt: new Date() }
        : null) as unknown as typeof authRepository.findParentByPhone;

    const messages: string[] = [];
    for (const input of [
      { phone: "+20999", password: "right-pass" },
      { phone: "+20100", password: "wrong-pass" },
    ]) {
      await assert.rejects(
        () => authService.loginParent(input),
        (err: unknown) => {
          if (!(err instanceof UnauthorizedError)) return false;
          messages.push(err.message);
          return true;
        }
      );
    }
    assert.equal(messages[0], messages[1]);

    const ok = await authService.loginParent({ phone: "+20100", password: "right-pass" });
    assert.deepEqual(ok.user, { id: "par-1", name: "H", phone: "+20100", image: null });
  });

  it("POST /children: 409 when a code is already linked to this parent", async () => {
    parentsRepository.findStudentsByCodes = (async () => [
      { id: "s1", studentCode: "STU-0001" },
    ]) as unknown as typeof parentsRepository.findStudentsByCodes;
    parentsRepository.findLinkedStudentIds = (async () => [{ studentId: "s1" }]) as unknown as typeof parentsRepository.findLinkedStudentIds;

    await assert.rejects(
      () => parentsService.addChildren("par-1", { studentCodes: ["STU-0001"] }),
      (err: unknown) => err instanceof ConflictError
    );
  });

  it("POST /children: 400 for an unknown code", async () => {
    parentsRepository.findStudentsByCodes = (async () => []) as unknown as typeof parentsRepository.findStudentsByCodes;
    await assert.rejects(
      () => parentsService.addChildren("par-1", { studentCodes: ["NOPE"] }),
      (err: unknown) => err instanceof BadRequestError
    );
  });

  it("DELETE /children/{studentId}: 404 when not linked to this parent", async () => {
    parentsRepository.unlinkChild = (async () => 0) as typeof parentsRepository.unlinkChild;
    await assert.rejects(
      () => parentsService.removeChild("par-1", "s-other"),
      (err: unknown) => err instanceof NotFoundError
    );
  });

  it("GET /children: placement and organization are null when the student is in no organization", async () => {
    parentsRepository.findChildren = (async () => [
      {
        id: "s1",
        name: "Ahmed",
        studentCode: "STU-0001",
        studentImage: null,
        grade: null,
        classroom: null,
        organizationId: null,
        organization: null,
      },
    ]) as unknown as typeof parentsRepository.findChildren;

    const out = await parentsService.listChildren("par-1");
    assert.deepEqual(out, [
      {
        id: "s1",
        name: "Ahmed",
        studentCode: "STU-0001",
        image: null,
        grade: null,
        classroom: null,
        organizationName: null,
        organizationNameAr: null,
        pickupPointId: null,
      },
    ]);
  });

  it("GET /notifications: a studentId not linked to this parent → 404; queries are bounded by parentId", async () => {
    parentsRepository.isLinked = (async () => false) as typeof parentsRepository.isLinked;
    await assert.rejects(
      () => parentsService.listNotifications("par-1", { studentId: "s-of-other-parent" }),
      (err: unknown) => err instanceof NotFoundError
    );

    let usedParentId: string | undefined;
    parentsRepository.findNotifications = (async (parentId: string) => {
      usedParentId = parentId;
      return {
        items: [
          {
            id: "pn1",
            alertType: "driverComing",
            studentId: "s1",
            runId: "run-1",
            pickupPointId: "p2",
            createdAt: new Date("2026-12-01T05:22:00Z"),
            student: { name: "Ahmed" },
            trip: { rideName: "Morning Route 1", rideNameAr: "رحلة الصباح 1" },
            pickupPoint: { pickupPointName: "Gate 5", pickupPointNameAr: "البوابة 5" },
          },
        ],
        total: 1,
      };
    }) as unknown as typeof parentsRepository.findNotifications;
    parentsRepository.findRunStopOrders = (async () => [
      { runId: "run-1", pickupPointId: "p2", order: 2 },
    ]) as unknown as typeof parentsRepository.findRunStopOrders;

    const page = await parentsService.listNotifications("par-1", { page: "1", limit: "20" });
    assert.equal(usedParentId, "par-1");
    assert.deepEqual(page, {
      items: [
        {
          id: "pn1",
          alertType: "driverComing",
          studentId: "s1",
          studentName: "Ahmed",
          tripId: "run-1",
          rideName: "Morning Route 1",
          rideNameAr: "رحلة الصباح 1",
          pickupPointId: "p2",
          pickupPointName: "Gate 5",
          pickupPointNameAr: "البوابة 5",
          order: 2,
          referenceId: null,
          createdAt: "2026-12-01T05:22:00.000Z",
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });
});

// ── home shape ──────────────────────────────────────────────────────────────

describe("Parent home trip shape (contract v2 §4.6)", () => {
  const route = {
    routePickupPoints: [
      { pickupPointId: "p1", order: 1, pickupPoint: { pickupPointName: "Gate 3", pickupPointNameAr: "البوابة 3" } },
      { pickupPointId: "p2", order: 2, pickupPoint: { pickupPointName: "Gate 5", pickupPointNameAr: "البوابة 5" } },
      { pickupPointId: "p3", order: 3, pickupPoint: { pickupPointName: "Main Street", pickupPointNameAr: null } },
    ],
  };
  const baseTrip = {
    rideName: "Morning Route 1",
    rideNameAr: "رحلة الصباح 1",
    rideType: "morning" as const,
    startTime: "07:00",
    students: [{ pickupPointId: "p3" }],
    route,
  };

  it("before the start: every route stop is pending, no current stop", () => {
    const out = formatHomeTrip({
      id: "run-1",
      date: "2026-12-01",
      status: "notStarted",
      pickupPoints: [],
      trip: baseTrip,
    } as unknown as ParentTodayRun);

    assert.equal(out.id, "run-1");
    assert.equal(out.status, "notStarted");
    assert.equal(out.studentPickupPointId, "p3");
    assert.equal(out.currentPickupPointId, null);
    assert.deepEqual(
      out.pickupPoints.map((p) => [p.id, p.order, p.status, p.isStudentStop, p.arrivedAt, p.completedAt]),
      [
        ["p1", 1, "pending", false, null, null],
        ["p2", 2, "pending", false, null, null],
        ["p3", 3, "pending", true, null, null],
      ]
    );
    assert.equal(out.pickupPoints[2]?.pickupPointNameAr, null);
  });

  it("after the start: uses the run snapshot; currentPickupPointId is the arrived stop", () => {
    const out = formatHomeTrip({
      id: "run-1",
      date: "2026-12-01",
      status: "inProgress",
      pickupPoints: [
        { pickupPointId: "p1", order: 1, status: "completed", arrivedAt: new Date("2026-12-01T05:10:00Z"), completedAt: new Date("2026-12-01T05:14:00Z"), pickupPoint: route.routePickupPoints[0]!.pickupPoint },
        { pickupPointId: "p2", order: 2, status: "arrived", arrivedAt: new Date("2026-12-01T05:22:00Z"), completedAt: null, pickupPoint: route.routePickupPoints[1]!.pickupPoint },
        { pickupPointId: "p3", order: 3, status: "pending", arrivedAt: null, completedAt: null, pickupPoint: route.routePickupPoints[2]!.pickupPoint },
      ],
      trip: baseTrip,
    } as unknown as ParentTodayRun);

    assert.deepEqual(Object.keys(out), [
      "id",
      "rideName",
      "rideNameAr",
      "rideType",
      "date",
      "startTime",
      "status",
      "attendanceStatus",
      "studentPickupPointId",
      "currentPickupPointId",
      "pickupPoints",
    ]);
    assert.equal(out.attendanceStatus, null);
    assert.equal(out.currentPickupPointId, "p2");
    assert.deepEqual(out.pickupPoints[0], {
      id: "p1",
      pickupPointName: "Gate 3",
      pickupPointNameAr: "البوابة 3",
      order: 1,
      status: "completed",
      isStudentStop: false,
      arrivedAt: "2026-12-01T05:10:00.000Z",
      completedAt: "2026-12-01T05:14:00.000Z",
    });
  });
});
