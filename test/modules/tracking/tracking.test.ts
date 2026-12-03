import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../src/core/errors/app-error";
import { prisma } from "../../../src/prisma/client";
import { driverAppRepository } from "../../../src/modules/drivers/driver-app.repository";
import { driverAppService } from "../../../src/modules/drivers/driver-app.service";
import { tripsRepository } from "../../../src/modules/trips/trips.repository";
import { tripsService } from "../../../src/modules/trips/trips.service";
import { trackingRepository } from "../../../src/modules/tracking/tracking.repository";
import { trackingService } from "../../../src/modules/tracking/tracking.service";

describe("v1.2 Pickup-Point Tracking", () => {
  const origTx = prisma.$transaction;
  const origFindRunForUser = trackingRepository.findRunForUser;
  const origFindRunInOrg = trackingRepository.findRunInOrg;
  const origFindApproaching = trackingRepository.findApproachingStop;
  const origFindArrived = trackingRepository.findArrivedStop;
  const origArriveStop = trackingRepository.arriveStop;
  const origCompleteStop = trackingRepository.completeStop;
  const origSetNext = trackingRepository.setNextStopApproaching;
  const origCreateAlert = trackingRepository.createAlert;
  const origFindStudentsForStop = trackingRepository.findStudentsForStop;
  const origFindRunStops = trackingRepository.findRunStops;
  const origFindRunAlerts = trackingRepository.findRunAlerts;
  const origFindTripInOrg = trackingRepository.findTripInOrg;
  const origFindOrgRunSafe = trackingRepository.findOrgRunForTripSafe;

  const origFindDetail = driverAppRepository.findRunDetailForUser;
  const origFindBasic = driverAppRepository.findRunBasicForUser;
  const origFindInProgress = driverAppRepository.findUserInProgressRun;
  const origStartTx = driverAppRepository.startRunTransaction;
  const origEndTx = driverAppRepository.endRunTransaction;

  const origFindDriver = tripsRepository.findDriverInOrg;
  const origFindVehicle = tripsRepository.findVehicleInOrg;
  const origFindRoute = tripsRepository.findRouteInOrg;
  const origFindStudents = tripsRepository.findStudentsInOrg;
  const origFindRoutePps = tripsRepository.findRoutePickupPointIds;

  afterEach(() => {
    prisma.$transaction = origTx;
    trackingRepository.findRunForUser = origFindRunForUser;
    trackingRepository.findRunInOrg = origFindRunInOrg;
    trackingRepository.findApproachingStop = origFindApproaching;
    trackingRepository.findArrivedStop = origFindArrived;
    trackingRepository.arriveStop = origArriveStop;
    trackingRepository.completeStop = origCompleteStop;
    trackingRepository.setNextStopApproaching = origSetNext;
    trackingRepository.createAlert = origCreateAlert;
    trackingRepository.findStudentsForStop = origFindStudentsForStop;
    trackingRepository.findRunStops = origFindRunStops;
    trackingRepository.findRunAlerts = origFindRunAlerts;
    trackingRepository.findTripInOrg = origFindTripInOrg;
    trackingRepository.findOrgRunForTripSafe = origFindOrgRunSafe;

    driverAppRepository.findRunDetailForUser = origFindDetail;
    driverAppRepository.findRunBasicForUser = origFindBasic;
    driverAppRepository.findUserInProgressRun = origFindInProgress;
    driverAppRepository.startRunTransaction = origStartTx;
    driverAppRepository.endRunTransaction = origEndTx;

    tripsRepository.findDriverInOrg = origFindDriver;
    tripsRepository.findVehicleInOrg = origFindVehicle;
    tripsRepository.findRouteInOrg = origFindRoute;
    tripsRepository.findStudentsInOrg = origFindStudents;
    tripsRepository.findRoutePickupPointIds = origFindRoutePps;
  });

  it("walks full stop state machine (pending -> approaching -> arrived -> completed) with alerts, student snapshots, and last-stop null", async () => {
    // In-memory state for a 2-stop run with 3 students (s1->pp1, s2->pp2, s3->unassigned)
    const stopsState = [
      {
        id: "rsp-1",
        runId: "run-1",
        pickupPointId: "pp-1",
        order: 1,
        status: "approaching" as "pending" | "approaching" | "arrived" | "completed",
        arrivedAt: null as Date | null,
        completedAt: null as Date | null,
        pickupPoint: { pickupPointName: "Gate 1", pickupPointNameAr: "بوابة 1" },
      },
      {
        id: "rsp-2",
        runId: "run-1",
        pickupPointId: "pp-2",
        order: 2,
        status: "pending" as "pending" | "approaching" | "arrived" | "completed",
        arrivedAt: null as Date | null,
        completedAt: null as Date | null,
        pickupPoint: { pickupPointName: "Gate 2", pickupPointNameAr: "بوابة 2" },
      },
    ];
    const tripStudents = [
      { studentId: "s-1", pickupPointId: "pp-1", name: "Ali", parentNum: "+20111" },
      { studentId: "s-2", pickupPointId: "pp-2", name: "Mona", parentNum: "+20122" },
      { studentId: "s-3", pickupPointId: null, name: "NoStop", parentNum: "+20133" },
    ];
    const alerts: Array<{
      id: string;
      runId: string;
      tripId: string;
      pickupPointId: string;
      alertType: "approaching" | "arrived";
      studentIds: string[];
      createdAt: Date;
    }> = [
      {
        id: "al-1",
        runId: "run-1",
        tripId: "trip-1",
        pickupPointId: "pp-1",
        alertType: "approaching",
        studentIds: ["s-1"],
        createdAt: new Date("2026-12-01T05:00:00Z"),
      },
    ];

    // Parent links: s-1 → par-A + par-B, s-2 → par-A, s-3 (no stop) → par-C.
    const parentLinks: Record<string, string[]> = {
      "s-1": ["par-A", "par-B"],
      "s-2": ["par-A"],
      "s-3": ["par-C"],
    };
    const parentNotifications: Array<{
      parentId: string;
      studentId: string;
      pickupPointId: string;
      alertType: string;
    }> = [];
    // In-memory transaction client used by createParentNotifications.
    const fakeTx = {
      tripRunPickupPoint: {
        findMany: async () => stopsState.map((s) => ({ pickupPointId: s.pickupPointId, order: s.order })),
      },
      tripStudent: {
        findMany: async () =>
          tripStudents
            .filter((s) => s.pickupPointId !== null)
            .map((s) => ({
              studentId: s.studentId,
              pickupPointId: s.pickupPointId,
              student: { parentLinks: (parentLinks[s.studentId] ?? []).map((parentId) => ({ parentId })) },
            })),
      },
      // No parent devices in this test → no push deliveries.
      parentDevice: { findMany: async () => [] },
      parentPushDelivery: { createMany: async () => ({ count: 0 }) },
      parentNotification: {
        createMany: async ({ data }: { data: typeof parentNotifications }) => {
          parentNotifications.push(...data);
          return { count: data.length };
        },
      },
    };
    prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx)) as typeof prisma.$transaction;

    trackingRepository.findRunForUser = (async (_org: string, runId: string, userId: string) =>
      runId === "run-1" && (userId === "drv-1" || userId === "co-1")
        ? { id: "run-1", status: "inProgress", tripId: "trip-1", organizationId: "org-1" }
        : null) as unknown as typeof trackingRepository.findRunForUser;

    trackingRepository.findApproachingStop = (async () =>
      stopsState.find((s) => s.status === "approaching") ?? null) as unknown as typeof trackingRepository.findApproachingStop;

    trackingRepository.findArrivedStop = (async () =>
      stopsState.find((s) => s.status === "arrived") ?? null) as unknown as typeof trackingRepository.findArrivedStop;

    trackingRepository.arriveStop = (async (_tx: unknown, _runId: string, ppId: string, now: Date) => {
      const target = stopsState.find((s) => s.pickupPointId === ppId && s.status === "approaching");
      if (!target) return 0;
      target.status = "arrived";
      target.arrivedAt = now;
      return 1;
    }) as unknown as typeof trackingRepository.arriveStop;

    trackingRepository.completeStop = (async (_tx: unknown, _runId: string, ppId: string, now: Date) => {
      const target = stopsState.find((s) => s.pickupPointId === ppId && s.status === "arrived");
      if (!target) return 0;
      target.status = "completed";
      target.completedAt = now;
      return 1;
    }) as unknown as typeof trackingRepository.completeStop;

    trackingRepository.setNextStopApproaching = (async (_tx: unknown, _runId: string, completedOrder: number) => {
      const next = stopsState.find((s) => s.order === completedOrder + 1);
      if (!next) return null;
      next.status = "approaching";
      return { pickupPointId: next.pickupPointId, order: next.order };
    }) as unknown as typeof trackingRepository.setNextStopApproaching;

    trackingRepository.findStudentsForStop = (async (_tripId: string, ppId: string) =>
      tripStudents
        .filter((s) => s.pickupPointId === ppId)
        .map((s) => ({ studentId: s.studentId }))) as unknown as typeof trackingRepository.findStudentsForStop;

    trackingRepository.createAlert = (async (
      _tx: unknown,
      params: { runId: string; tripId: string; pickupPointId: string; alertType: "approaching" | "arrived"; studentIds: string[] }
    ) => {
      const id = `al-${alerts.length + 1}`;
      alerts.unshift({
        id,
        runId: params.runId,
        tripId: params.tripId,
        pickupPointId: params.pickupPointId,
        alertType: params.alertType,
        studentIds: params.studentIds,
        createdAt: new Date(Date.now() + alerts.length * 1000),
      });
      return id;
    }) as unknown as typeof trackingRepository.createAlert;

    trackingRepository.findRunStops = (async () => stopsState) as unknown as typeof trackingRepository.findRunStops;
    trackingRepository.findRunAlerts = (async (_runId: string, opts: { pickupPointId?: string }) =>
      alerts
        .filter((a) => !opts.pickupPointId || a.pickupPointId === opts.pickupPointId)
        .map((a) => ({
          ...a,
          pickupPoint: stopsState.find((s) => s.pickupPointId === a.pickupPointId)!.pickupPoint,
          students: a.studentIds.map((sid) => {
            const st = tripStudents.find((x) => x.studentId === sid)!;
            return { student: { id: st.studentId, name: st.name, parentNum: st.parentNum } };
          }),
        }))) as unknown as typeof trackingRepository.findRunAlerts;

    // Coordinator arrives at pp-1 (allowed!)
    const arrive1 = await trackingService.arriveStop("org-1", "co-1", "run-1", "pp-1");
    assert.equal(arrive1.status, "arrived");
    assert.equal(arrive1.order, 1);
    assert.equal(arrive1.alert.alertType, "arrived");

    // 409 on skipping pp-1 complete / arriving at pp-2 early
    await assert.rejects(
      () => trackingService.arriveStop("org-1", "drv-1", "run-1", "pp-2"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // Driver completes pp-1 -> pp-2 becomes approaching + alert created for s-2
    const comp1 = await trackingService.completeStop("org-1", "drv-1", "run-1", "pp-1");
    assert.equal(comp1.completedPickupPointId, "pp-1");
    assert.deepEqual(comp1.nextPickupPoint, {
      pickupPointId: "pp-2",
      order: 2,
      status: "approaching",
    });
    assert.equal(comp1.alert?.alertType, "approaching");
    assert.equal(comp1.alert?.pickupPointId, "pp-2");

    // 409 going backwards (completing pp-1 again or arriving at pp-1)
    await assert.rejects(
      () => trackingService.completeStop("org-1", "drv-1", "run-1", "pp-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
    await assert.rejects(
      () => trackingService.arriveStop("org-1", "drv-1", "run-1", "pp-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // Arrive at pp-2, then complete pp-2 (last stop -> nextPickupPoint & alert are null)
    await trackingService.arriveStop("org-1", "drv-1", "run-1", "pp-2");
    const comp2 = await trackingService.completeStop("org-1", "drv-1", "run-1", "pp-2");
    assert.equal(comp2.completedPickupPointId, "pp-2");
    assert.equal(comp2.nextPickupPoint, null);
    assert.equal(comp2.alert, null);

    // Alerts: 4 total (initial pp1 approaching, pp1 arrived, pp2 approaching, pp2 arrived); s-3 never included
    const allAlerts = await trackingService.getDriverAlerts("org-1", "drv-1", "run-1");
    assert.equal(allAlerts.length, 4);
    assert.equal(allAlerts[0]?.order, 2);
    for (const al of allAlerts) {
      assert.ok(al.students.every((s) => s.id !== "s-3"));
    }
    const pp1Alerts = await trackingService.getDriverAlerts("org-1", "drv-1", "run-1", "pp-1");
    assert.equal(pp1Alerts.length, 2);
    assert.equal(pp1Alerts[0]?.students[0]?.id, "s-1");

    // Parent notifications (contract v2 §4.7), one per linked parent; the
    // rejected (409) calls created none, and s-3 (no pickup point) got none.
    const summary = parentNotifications.map(
      (n) => `${n.parentId}|${n.studentId}|${n.alertType}|${n.pickupPointId}`
    );
    assert.deepEqual(summary, [
      // arrive pp-1 (order 1)
      "par-A|s-1|arrived|pp-1",
      "par-B|s-1|arrived|pp-1",
      "par-A|s-2|driverComing|pp-1",
      // complete pp-1: nothing for s-1 (own stop), stopUpdated for s-2
      "par-A|s-2|stopUpdated|pp-1",
      // arrive pp-2 (order 2)
      "par-A|s-1|stopUpdated|pp-2",
      "par-B|s-1|stopUpdated|pp-2",
      "par-A|s-2|arrived|pp-2",
      // complete pp-2: stopUpdated for s-1, nothing for s-2 (own stop)
      "par-A|s-1|stopUpdated|pp-2",
      "par-B|s-1|stopUpdated|pp-2",
    ]);
    assert.ok(parentNotifications.every((n) => n.parentId !== "par-C"));
  });

  it("blocks /trip/end with 409 until all stops are completed", async () => {
    driverAppRepository.findRunBasicForUser = (async () => ({
      id: "run-1",
      status: "inProgress",
    })) as unknown as typeof driverAppRepository.findRunBasicForUser;
    driverAppRepository.endRunTransaction = async () => {
      throw new ConflictError("All pickup points must be completed before ending the trip");
    };

    await assert.rejects(
      () => driverAppService.endTrip("org-1", "drv-1", "run-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("handles concurrent arrive calls safely: one wins, second gets 409 and only 1 alert is created", async () => {
    let stopStatus: "approaching" | "arrived" = "approaching";
    let alertCount = 0;
    let parentNotificationCount = 0;
    const fakeTx = {
      tripRunPickupPoint: { findMany: async () => [{ pickupPointId: "pp-1", order: 1 }] },
      tripStudent: {
        findMany: async () => [
          { studentId: "s-1", pickupPointId: "pp-1", student: { parentLinks: [{ parentId: "par-A" }] } },
        ],
      },
      // No parent devices in this test → no push deliveries.
      parentDevice: { findMany: async () => [] },
      parentPushDelivery: { createMany: async () => ({ count: 0 }) },
      parentNotification: {
        createMany: async ({ data }: { data: unknown[] }) => {
          parentNotificationCount += data.length;
          return { count: data.length };
        },
      },
    };

    prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx)) as typeof prisma.$transaction;
    trackingRepository.findRunForUser = (async () => ({
      id: "run-1",
      status: "inProgress",
      tripId: "trip-1",
      organizationId: "org-1",
    })) as unknown as typeof trackingRepository.findRunForUser;
    trackingRepository.findApproachingStop = (async () => ({
      id: "rsp-1",
      pickupPointId: "pp-1",
      order: 1,
    })) as unknown as typeof trackingRepository.findApproachingStop;
    trackingRepository.arriveStop = (async () => {
      if (stopStatus !== "approaching") return 0;
      stopStatus = "arrived";
      return 1;
    }) as unknown as typeof trackingRepository.arriveStop;
    trackingRepository.findStudentsForStop = (async () => []) as unknown as typeof trackingRepository.findStudentsForStop;
    trackingRepository.createAlert = (async () => {
      alertCount++;
      return `al-${alertCount}`;
    }) as unknown as typeof trackingRepository.createAlert;

    const results = await Promise.allSettled([
      trackingService.arriveStop("org-1", "drv-1", "run-1", "pp-1"),
      trackingService.arriveStop("org-1", "drv-1", "run-1", "pp-1"),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0] && rejected[0].reason instanceof ConflictError);
    assert.equal(alertCount, 1);
    // The retried/concurrent check-in never duplicates the parent notification.
    assert.equal(parentNotificationCount, 1);
  });

  it("enforces driver track 403 for unassigned same-org driver, 404 for foreign org, and 409 for notStarted", async () => {
    trackingRepository.findRunInOrg = (async (orgId: string) =>
      orgId === "org-1"
        ? {
            id: "run-1",
            status: "notStarted",
            tripId: "trip-1",
            organizationId: "org-1",
            driverId: "drv-1",
            coordinatorId: "co-1",
          }
        : null) as unknown as typeof trackingRepository.findRunInOrg;

    // Foreign org -> 404
    await assert.rejects(
      () => trackingService.getDriverTrack("org-2", "drv-other", "run-1"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );

    // Same org, different driver -> 403
    await assert.rejects(
      () => trackingService.getDriverTrack("org-1", "drv-other", "run-1"),
      (err: unknown) => err instanceof ForbiddenError && err.statusCode === 403
    );

    // Assigned driver, trip notStarted -> 409
    await assert.rejects(
      () => trackingService.getDriverTrack("org-1", "drv-1", "run-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("org track & alerts are org-isolated, select inProgress/today run, and return 409 if notStarted", async () => {
    trackingRepository.findTripInOrg = (async (orgId: string, tripId: string) =>
      orgId === "org-1" && tripId === "trip-1" ? { id: "trip-1" } : null) as unknown as typeof trackingRepository.findTripInOrg;

    // Foreign org -> 404
    await assert.rejects(
      () => trackingService.getOrgTrack("org-2", "trip-1"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
    await assert.rejects(
      () => trackingService.getOrgAlerts("org-2", "trip-1"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );

    // notStarted -> 409 on track
    trackingRepository.findOrgRunForTripSafe = (async () => ({
      id: "run-1",
      status: "notStarted",
      tripId: "trip-1",
    })) as unknown as typeof trackingRepository.findOrgRunForTripSafe;
    await assert.rejects(
      () => trackingService.getOrgTrack("org-1", "trip-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // inProgress -> returns track with currentPickupPointId = arrived else approaching
    trackingRepository.findOrgRunForTripSafe = (async () => ({
      id: "run-1",
      status: "inProgress",
      tripId: "trip-1",
    })) as unknown as typeof trackingRepository.findOrgRunForTripSafe;
    trackingRepository.findRunStops = (async () => [
      {
        pickupPointId: "pp-1",
        order: 1,
        status: "completed",
        arrivedAt: new Date("2026-12-01T05:10:00Z"),
        completedAt: new Date("2026-12-01T05:14:00Z"),
        pickupPoint: { pickupPointName: "Gate 1", pickupPointNameAr: "بوابة 1" },
      },
      {
        pickupPointId: "pp-2",
        order: 2,
        status: "approaching",
        arrivedAt: null,
        completedAt: null,
        pickupPoint: { pickupPointName: "Gate 2", pickupPointNameAr: "بوابة 2" },
      },
    ]) as unknown as typeof trackingRepository.findRunStops;

    const track = await trackingService.getOrgTrack("org-1", "trip-1");
    assert.equal(track.tripId, "trip-1");
    assert.equal(track.currentPickupPointId, "pp-2");
    assert.equal(track.pickupPoints.length, 2);
  });

  it("route edit after start does not change a running trip's pickup points in GET /drivers/trips/{id}", async () => {
    driverAppRepository.findRunDetailForUser = (async () => ({
      id: "run-1",
      date: "2026-12-01",
      status: "inProgress",
      driver: { id: "drv-1", name: "Omar", phone: "+2010" },
      coordinator: null,
      // Snapshot captured at start (1 stop: pp-old)
      pickupPoints: [
        {
          order: 1,
          status: "approaching",
          arrivedAt: null,
          completedAt: null,
          pickupPoint: {
            id: "pp-old",
            pickupPointName: "Old Stop",
            pickupPointNameAr: null,
            address: "Addr 1",
            addressAr: null,
            lat: 30.0,
            lng: 31.0,
          },
        },
      ],
      trip: {
        rideName: "Morning",
        rideNameAr: null,
        rideType: "morning",
        startTime: "07:00",
        vehicle: { id: "v-1", busNum: "12", plateNum: "ABC", maxSeats: 20 },
        route: {
          id: "rt-1",
          routeName: "Route 1",
          routeNameAr: null,
          // Route was edited after start to have pp-new instead!
          routePickupPoints: [
            {
              order: 1,
              pickupPoint: {
                id: "pp-new",
                pickupPointName: "New Stop",
                pickupPointNameAr: null,
                address: "Addr 2",
                addressAr: null,
                lat: 30.1,
                lng: 31.1,
              },
            },
          ],
        },
        students: [
          {
            pickupPointId: "pp-old",
            student: {
              id: "s-1",
              name: "Ahmed",
              studentCode: "STU-0001",
              grade: "3",
              classroom: "A",
              studentImage: null,
              parentNum: "+2012",
            },
          },
        ],
      },
    })) as unknown as typeof driverAppRepository.findRunDetailForUser;

    const detail = await driverAppService.getTripDetail("org-1", "drv-1", "run-1");
    assert.equal(detail.route.pickupPoints.length, 1);
    assert.equal(detail.route.pickupPoints[0]?.id, "pp-old");
    assert.equal(detail.route.pickupPoints[0]?.status, "approaching");
    assert.equal(detail.students[0]?.pickupPointId, "pp-old");
  });

  it("rejects (400) trip creation when student's pickupPointId does not belong to the trip's route", async () => {
    tripsRepository.findDriverInOrg = (async () => ({ id: "drv-1" })) as unknown as typeof tripsRepository.findDriverInOrg;
    tripsRepository.findVehicleInOrg = (async () => ({ id: "v-1" })) as unknown as typeof tripsRepository.findVehicleInOrg;
    tripsRepository.findRouteInOrg = (async () => ({ id: "rt-1" })) as unknown as typeof tripsRepository.findRouteInOrg;
    tripsRepository.findStudentsInOrg = (async () => ["s-1"]) as unknown as typeof tripsRepository.findStudentsInOrg;
    tripsRepository.findRoutePickupPointIds = (async () => ["pp-1"]) as unknown as typeof tripsRepository.findRoutePickupPointIds;

    await assert.rejects(
      () =>
        tripsService.create("org-1", {
          rideName: "Morning",
          rideType: "morning",
          frequency: "once",
          startDate: "2026-12-01",
          startTime: "07:00",
          driverId: "drv-1",
          vehicleId: "v-1",
          routeId: "rt-1",
          students: [{ studentId: "s-1", pickupPointId: "pp-wrong-route" }],
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );
  });
});
