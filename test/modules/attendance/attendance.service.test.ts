import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { RealtimeEvent, noopRealtimePublisher, setRealtimePublisher } from "../../../src/core/events/realtime-events";
import { prisma } from "../../../src/prisma/client";
import {
  applyAfternoonStartList,
  attendanceService,
  BOARDING_REQUIRED_MESSAGE,
} from "../../../src/modules/attendance/attendance.service";
import { attendanceRepository } from "../../../src/modules/attendance/attendance.repository";
import { driverAppRepository } from "../../../src/modules/drivers/driver-app.repository";
import { driverAppService } from "../../../src/modules/drivers/driver-app.service";
import { parentsRepository } from "../../../src/modules/parents/parents.repository";
import { trackingRepository } from "../../../src/modules/tracking/tracking.repository";
import { trackingService } from "../../../src/modules/tracking/tracking.service";
import { FakePhase2Db } from "../../helpers/fake-phase2-db";

/**
 * Contract v1.3 Part 7 (driver attendance) and §9.6 (parent attendance).
 * Morning run rM: stop p1 (order 1, arrived) has s1, s2 and s4 (s4 moved to
 * another organization: history only); stop p2 (pending) has s3.
 * Afternoon run rA: s1, s2, s3 on the trip.
 */
function seed(db: FakePhase2Db) {
  db.t.organizations.push({ id: "o1", name: "Org", nameAr: "منظمة", status: "active" });
  db.t.students.push(
    { id: "s1", name: "Ahmed", studentCode: "STU-1", organizationId: "o1" },
    { id: "s2", name: "Mona", studentCode: "STU-2", organizationId: "o1" },
    { id: "s3", name: "Omar", studentCode: "STU-3", organizationId: "o1" },
    { id: "s4", name: "Zeina", studentCode: "STU-4", organizationId: "o2" }
  );
  db.t.parentStudents.push(
    { parentId: "par1", studentId: "s1" },
    { parentId: "par2", studentId: "s2" },
    { parentId: "par3", studentId: "s3" },
    { parentId: "par4", studentId: "s4" }
  );
  db.t.devices.push({ parentId: "par2", token: "tok-par2" });
  db.t.trips.push(
    { id: "tM", organizationId: "o1", rideType: "morning" },
    { id: "tA", organizationId: "o1", rideType: "afternoon" }
  );
  db.t.tripStudents.push(
    { tripId: "tM", studentId: "s1", pickupPointId: "p1" },
    { tripId: "tM", studentId: "s2", pickupPointId: "p1" },
    { tripId: "tM", studentId: "s4", pickupPointId: "p1" },
    { tripId: "tM", studentId: "s3", pickupPointId: "p2" },
    { tripId: "tA", studentId: "s1", pickupPointId: "p1" },
    { tripId: "tA", studentId: "s2", pickupPointId: null },
    { tripId: "tA", studentId: "s3", pickupPointId: "p2" }
  );
  db.t.tripRuns.push(
    { id: "rM", tripId: "tM", organizationId: "o1", status: "inProgress", driverId: "d1", coordinatorId: null },
    { id: "rA", tripId: "tA", organizationId: "o1", status: "inProgress", driverId: "d1", coordinatorId: "c1" }
  );
  db.t.runStops.push(
    { runId: "rM", pickupPointId: "p1", order: 1, status: "arrived", boardingSavedAt: null },
    { runId: "rM", pickupPointId: "p2", order: 2, status: "pending", boardingSavedAt: null }
  );
}

describe("Driver attendance (contract v1.3 Part 7)", () => {
  let db: FakePhase2Db;
  let events: RealtimeEvent[];
  const origTracking = {
    findRunForUser: trackingRepository.findRunForUser,
    findArrivedStop: trackingRepository.findArrivedStop,
    completeStop: trackingRepository.completeStop,
  };
  const origFindRunBasic = driverAppRepository.findRunBasicForUser;
  const origIsLinked = parentsRepository.isLinked;
  const origFindForStudent = attendanceRepository.findForStudentOnDate;

  beforeEach(() => {
    db = new FakePhase2Db().install();
    seed(db);
    events = [];
    setRealtimePublisher({ publish: (e) => events.push(...e), disconnectOrganization: () => undefined });
  });

  afterEach(() => {
    db.uninstall();
    setRealtimePublisher(noopRealtimePublisher);
    Object.assign(trackingRepository, origTracking);
    driverAppRepository.findRunBasicForUser = origFindRunBasic;
    parentsRepository.isLinked = origIsLinked;
    attendanceRepository.findForStudentOnDate = origFindForStudent;
  });

  const stop = (runId: string, pp: string) => db.t.runStops.find((s) => s.runId === runId && s.pickupPointId === pp)!;
  const mark = (runId: string, sid: string) => db.t.attendances.find((a) => a.runId === runId && a.studentId === sid);

  // ── Morning boarding (§7.1) ──────────────────────────────────────────────

  it("boarding: 404 for a trip of another driver, 409 afternoon / not inProgress / not the arrived stop", async () => {
    await assert.rejects(() => attendanceService.saveBoarding("o1", "d-other", "rM", "p1", []), NotFoundError);
    await assert.rejects(() => attendanceService.saveBoarding("o2", "d1", "rM", "p1", []), NotFoundError);
    await assert.rejects(
      () => attendanceService.saveBoarding("o1", "d1", "rA", "p1", []),
      (e: unknown) => e instanceof ConflictError && /morning/.test(e.message)
    );
    await assert.rejects(
      () => attendanceService.saveBoarding("o1", "d1", "rM", "p2", []),
      (e: unknown) => e instanceof ConflictError && /arrived stop/.test(e.message)
    );
    db.t.tripRuns.find((r) => r.id === "rM")!.status = "finished";
    await assert.rejects(
      () => attendanceService.saveBoarding("o1", "d1", "rM", "p1", []),
      (e: unknown) => e instanceof ConflictError && /not in progress/.test(e.message)
    );
    assert.equal(stop("rM", "p1").boardingSavedAt, null);
  });

  it("boarding: 400 for an id not assigned to this stop; nothing is written (rollback)", async () => {
    await assert.rejects(
      () => attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s1", "s3"]),
      (e: unknown) => e instanceof BadRequestError && e.errors[0]!.field === "studentIds"
    );
    // s4 is on the stop as history only (moved to another organization).
    await assert.rejects(() => attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s4"]), BadRequestError);
    assert.equal(stop("rM", "p1").boardingSavedAt, null);
    assert.equal(db.t.attendances.length, 0);
    assert.equal(db.t.notifications.length, 0);
  });

  it("boarding: boarded + absent, absent notification (+ push outbox) per parent, events after commit", async () => {
    const out = await attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s1"]);
    assert.deepEqual(out, {
      tripId: "rM",
      pickupPointId: "p1",
      boarded: [{ id: "s1", name: "Ahmed" }],
      absent: [{ id: "s2", name: "Mona" }],
    });
    assert.ok(stop("rM", "p1").boardingSavedAt instanceof Date);
    assert.equal(mark("rM", "s1")!.status, "boarded");
    assert.equal(mark("rM", "s2")!.status, "absent");
    assert.equal(mark("rM", "s4"), undefined);

    assert.equal(db.t.notifications.length, 1);
    const n = db.t.notifications[0]!;
    assert.equal(n.parentId, "par2");
    assert.equal(n.alertType, "absent");
    assert.equal(n.runId, "rM");
    assert.equal(n.tripId, "tM");
    assert.equal(n.pickupPointId, "p1");
    assert.equal(n.referenceId, null);
    assert.deepEqual(
      db.t.deliveries.map((d) => [d.notificationId, d.token, d.status]),
      [[n.id, "tok-par2", "pending"]]
    );

    assert.deepEqual(
      events.map((e) => (e.name === "student:attendance" ? [e.payload.studentId, e.payload.status, e.payload.tripId, e.parentIds] : null)),
      [
        ["s1", "boarded", "rM", ["par1"]],
        ["s2", "absent", "rM", ["par2"]],
      ]
    );
  });

  it("boarding again before complete replaces the list; only changed students notify / emit", async () => {
    await attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s1"]);
    events = [];
    const out = await attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s2"]);
    assert.deepEqual(out.boarded, [{ id: "s2", name: "Mona" }]);
    assert.deepEqual(out.absent, [{ id: "s1", name: "Ahmed" }]);
    assert.equal(mark("rM", "s1")!.status, "absent");
    assert.equal(mark("rM", "s2")!.status, "boarded");
    assert.equal(db.t.attendances.length, 2, "one row per (run, student)");
    // s1 newly absent → one more notification (for par1); s2 is not re-notified.
    assert.deepEqual(
      db.t.notifications.map((n) => [n.parentId, n.studentId, n.alertType]),
      [
        ["par2", "s2", "absent"],
        ["par1", "s1", "absent"],
      ]
    );
    assert.equal(events.length, 2);
    // The same list again changes nothing.
    events = [];
    await attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s2"]);
    assert.equal(events.length, 0);
    assert.equal(db.t.notifications.length, 2);
  });

  it("boarding with an empty list marks every student of the stop absent", async () => {
    const out = await attendanceService.saveBoarding("o1", "d1", "rM", "p1", []);
    assert.deepEqual(out.boarded, []);
    assert.deepEqual(out.absent.map((s) => s.id), ["s1", "s2"]);
  });

  it("complete on a morning trip: 409 'Boarding list is required' until boarding succeeded; the update requires it", async () => {
    trackingRepository.findRunForUser = (async () => ({
      id: "rM", status: "inProgress", tripId: "tM", organizationId: "o1", trip: { rideType: "morning" },
    })) as unknown as typeof trackingRepository.findRunForUser;
    let savedAt: Date | null = null;
    trackingRepository.findArrivedStop = (async () => ({
      id: "x", pickupPointId: "p1", order: 1, boardingSavedAt: savedAt,
    })) as unknown as typeof trackingRepository.findArrivedStop;
    const requireFlags: boolean[] = [];
    trackingRepository.completeStop = (async (_tx: unknown, _r: string, _p: string, _n: Date, requireBoarding?: boolean) => {
      requireFlags.push(Boolean(requireBoarding));
      return 0;
    }) as typeof trackingRepository.completeStop;

    await assert.rejects(
      () => trackingService.completeStop("o1", "d1", "rM", "p1"),
      (e: unknown) => e instanceof ConflictError && e.message === BOARDING_REQUIRED_MESSAGE
    );
    assert.deepEqual(requireFlags, [], "rejected before the transaction");

    savedAt = new Date();
    await assert.rejects(() => trackingService.completeStop("o1", "d1", "rM", "p1"), ConflictError);
    assert.deepEqual(requireFlags, [true], "the conditional update also requires the saved list");
  });

  it("complete on an afternoon trip needs no boarding list", async () => {
    trackingRepository.findRunForUser = (async () => ({
      id: "rA", status: "inProgress", tripId: "tA", organizationId: "o1", trip: { rideType: "afternoon" },
    })) as unknown as typeof trackingRepository.findRunForUser;
    trackingRepository.findArrivedStop = (async () => ({
      id: "x", pickupPointId: "p1", order: 1, boardingSavedAt: null,
    })) as unknown as typeof trackingRepository.findArrivedStop;
    const flags: boolean[] = [];
    trackingRepository.completeStop = (async (_tx: unknown, _r: string, _p: string, _n: Date, requireBoarding?: boolean) => {
      flags.push(Boolean(requireBoarding));
      return 0;
    }) as typeof trackingRepository.completeStop;
    await assert.rejects(
      () => trackingService.completeStop("o1", "d1", "rA", "p1"),
      (e: unknown) => e instanceof ConflictError && e.message !== BOARDING_REQUIRED_MESSAGE
    );
    assert.deepEqual(flags, [false]);
  });

  // ── Afternoon start list (§7.2) ──────────────────────────────────────────

  it("start: 400 when studentIds is sent on a morning trip or missing on an afternoon trip", async () => {
    const rideType = { value: "morning" };
    driverAppRepository.findRunBasicForUser = (async () => ({
      id: "r", status: "notStarted", tripId: "t", trip: { rideType: rideType.value },
    })) as unknown as typeof driverAppRepository.findRunBasicForUser;

    await assert.rejects(
      () => driverAppService.startTrip("o1", "d1", "r", ["s1"]),
      (e: unknown) => e instanceof BadRequestError && e.errors[0]!.field === "studentIds"
    );
    rideType.value = "afternoon";
    await assert.rejects(
      () => driverAppService.startTrip("o1", "d1", "r", undefined),
      (e: unknown) => e instanceof BadRequestError && /required/.test(e.message)
    );
  });

  it("afternoon start list: 400 (rollback) for an id that is not on the trip", async () => {
    await assert.rejects(
      () => prisma.$transaction((tx) => applyAfternoonStartList(tx, { id: "rA", tripId: "tA", organizationId: "o1" }, ["s1", "s4"], new Date())),
      (e: unknown) => e instanceof BadRequestError && e.errors[0]!.field === "studentIds"
    );
    assert.equal(db.t.attendances.length, 0);
    assert.equal(db.t.notifications.length, 0);
  });

  it("afternoon start list: listed → toBeDropped, others → notRiding with an absent notification", async () => {
    const outcome = await prisma.$transaction((tx) =>
      applyAfternoonStartList(tx, { id: "rA", tripId: "tA", organizationId: "o1" }, ["s1", "s3"], new Date())
    );
    assert.equal(mark("rA", "s1")!.status, "toBeDropped");
    assert.equal(mark("rA", "s3")!.status, "toBeDropped");
    assert.equal(mark("rA", "s2")!.status, "notRiding");
    assert.deepEqual(outcome.changes.map((c) => [c.studentId, c.status]).sort(), [
      ["s1", "toBeDropped"], ["s2", "notRiding"], ["s3", "toBeDropped"],
    ]);
    // s2 has no stop on this trip: still notified (pickupPointId null).
    assert.deepEqual(
      db.t.notifications.map((n) => [n.parentId, n.alertType, n.pickupPointId]),
      [["par2", "absent", null]]
    );
  });

  // ── Arrived home (§7.2) ──────────────────────────────────────────────────

  it("arrived-home: 409 on a morning trip or when not inProgress", async () => {
    await assert.rejects(
      () => attendanceService.markArrivedHome("o1", "d1", "rM", ["s1"]),
      (e: unknown) => e instanceof ConflictError && /afternoon/.test(e.message)
    );
    db.t.tripRuns.find((r) => r.id === "rA")!.status = "finished";
    await assert.rejects(() => attendanceService.markArrivedHome("o1", "d1", "rA", ["s1"]), ConflictError);
  });

  it("arrived-home: only toBeDropped students; can be called more than once; arrivedHome notification", async () => {
    await prisma.$transaction((tx) =>
      applyAfternoonStartList(tx, { id: "rA", tripId: "tA", organizationId: "o1" }, ["s1", "s3"], new Date())
    );
    db.t.notifications = [];

    // s2 is notRiding → 409, and nothing changes for s1 either (one transaction).
    await assert.rejects(
      () => attendanceService.markArrivedHome("o1", "c1", "rA", ["s1", "s2"]),
      (e: unknown) => e instanceof ConflictError && /toBeDropped/.test(e.message)
    );
    assert.equal(mark("rA", "s1")!.status, "toBeDropped");

    const out = await attendanceService.markArrivedHome("o1", "c1", "rA", ["s1"]);
    assert.equal(out.tripId, "rA");
    assert.deepEqual(out.arrivedHome.map((s) => [s.id, s.name]), [["s1", "Ahmed"]]);
    assert.equal(typeof out.arrivedHome[0]!.markedAt, "string");
    assert.equal(mark("rA", "s1")!.status, "arrivedHome");
    assert.deepEqual(db.t.notifications.map((n) => [n.parentId, n.alertType, n.pickupPointId]), [["par1", "arrivedHome", "p1"]]);
    const last = events.at(-1)!;
    assert.deepEqual(last.name === "student:attendance" && last.payload.status, "arrivedHome");

    // Again for s1 → 409 (no longer toBeDropped); another call for s3 works.
    await assert.rejects(() => attendanceService.markArrivedHome("o1", "d1", "rA", ["s1"]), ConflictError);
    await attendanceService.markArrivedHome("o1", "d1", "rA", ["s3"]);
    assert.equal(mark("rA", "s3")!.status, "arrivedHome");
  });

  it("a failed transaction publishes no event", async () => {
    await assert.rejects(() => attendanceService.saveBoarding("o1", "d1", "rM", "p1", ["s3"]));
    await assert.rejects(() => attendanceService.markArrivedHome("o1", "d1", "rA", ["s1"]));
    assert.deepEqual(events, []);
  });

  // ── Parent GET /attendance (§9.6) ────────────────────────────────────────

  it("parent attendance: 404 for an unlinked child; one row per trip in the §9.6 shape", async () => {
    parentsRepository.isLinked = (async (p: string, s: string) => p === "par1" && s === "s1") as typeof parentsRepository.isLinked;
    attendanceRepository.findForStudentOnDate = (async () => [
      {
        status: "absent",
        markedAt: new Date("2026-12-07T05:20:00Z"),
        pickupPointId: "p1",
        pickupPoint: { pickupPointName: "Gate 3", pickupPointNameAr: "البوابة 3" },
        run: { id: "rM", date: "2026-12-07", trip: { rideName: "Morning Route 1", rideNameAr: "رحلة الصباح 1", rideType: "morning" } },
      },
    ]) as unknown as typeof attendanceRepository.findForStudentOnDate;

    await assert.rejects(() => attendanceService.listForParent("par2", "s1", "2026-12-07"), NotFoundError);
    assert.deepEqual(await attendanceService.listForParent("par1", "s1", "2026-12-07"), [
      {
        tripId: "rM",
        rideName: "Morning Route 1",
        rideNameAr: "رحلة الصباح 1",
        rideType: "morning",
        date: "2026-12-07",
        status: "absent",
        pickupPointId: "p1",
        pickupPointName: "Gate 3",
        pickupPointNameAr: "البوابة 3",
        markedAt: "2026-12-07T05:20:00.000Z",
      },
    ]);
    attendanceRepository.findForStudentOnDate = (async () => []) as unknown as typeof attendanceRepository.findForStudentOnDate;
    assert.deepEqual(await attendanceService.listForParent("par1", "s1", "2026-12-08"), []);
  });
});
