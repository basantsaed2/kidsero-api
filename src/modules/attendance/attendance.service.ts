/**
 * Driver attendance (contract v1.3 Part 7) and the parent attendance view (§9.6).
 *
 * - Morning: POST /trip/pickup-point/boarding saves the boarding list of the
 *   current arrived stop; students of that stop missing from the list are
 *   absent. Sending it again before complete replaces the list. Complete on a
 *   morning trip needs a saved list (`trip_run_pickup_points.boarding_saved_at`).
 * - Afternoon: POST /trip/start carries the list of students taken home
 *   (toBeDropped, the rest notRiding); POST /trip/students/arrived-home moves
 *   toBeDropped students to arrivedHome.
 *
 * Every change runs in ONE transaction together with its parent notifications
 * (absent / arrivedHome) and their push outbox rows. Realtime events
 * (student:attendance) are published only after the commit.
 *
 * Only students that are currently in the trip's organization take part
 * (students who moved to another organization stay on old trips as history).
 */
import { AttendanceStatus, Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { publishRealtime, StudentAttendanceEvent } from "../../core/events/realtime-events";
import { publishTripStatus } from "../realtime/trip-realtime.service";
import { prisma } from "../../prisma/client";
import {
  createStudentNotifications,
  findLinkedParents,
} from "../../services/notifications/parent-notifications";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { parentsRepository } from "../parents/parents.repository";
import { attendanceRepository, AttendanceWrite } from "./attendance.repository";

export interface AttendanceChange extends AttendanceWrite {
  name: string;
}

export interface AttendanceOutcome {
  changes: AttendanceChange[];
  parentsByStudent: Map<string, string[]>;
  markedAt: Date;
}

export const BOARDING_REQUIRED_MESSAGE = "Boarding list is required";

/** student:attendance events for the changed students (published after commit). */
export function buildAttendanceEvents(
  run: { id: string; tripId: string; organizationId: string; rideType: "morning" | "afternoon" },
  outcome: AttendanceOutcome
): StudentAttendanceEvent[] {
  return outcome.changes.map((c) => ({
    name: "student:attendance" as const,
    organizationId: run.organizationId,
    parentIds: outcome.parentsByStudent.get(c.studentId) ?? [],
    payload: {
      studentId: c.studentId,
      tripId: run.id,
      scheduleId: run.tripId,
      rideType: run.rideType,
      status: c.status,
      markedAt: outcome.markedAt.toISOString(),
    },
  }));
}

/** Notifications for the changes: absent for absent/notRiding, arrivedHome for arrivedHome. */
async function notifyChanges(
  tx: Prisma.TransactionClient,
  run: { id: string; tripId: string; organizationId: string },
  changes: readonly AttendanceChange[]
): Promise<Map<string, string[]>> {
  const parentsByStudent = await findLinkedParents(
    tx,
    changes.map((c) => c.studentId),
    run.organizationId
  );
  const alertOf = (s: AttendanceStatus) =>
    s === "absent" || s === "notRiding" ? ("absent" as const) : s === "arrivedHome" ? ("arrivedHome" as const) : null;

  const items = changes.flatMap((c) => {
    const alertType = alertOf(c.status);
    return alertType
      ? [{
          studentId: c.studentId,
          alertType,
          runId: run.id,
          tripId: run.tripId,
          pickupPointId: c.pickupPointId,
          referenceId: null,
        }]
      : [];
  });
  await createStudentNotifications(tx, items, parentsByStudent);
  return parentsByStudent;
}

/**
 * Afternoon start list (§7.2), called INSIDE the start transaction right after
 * the run became inProgress. Throws 400 (rolling the start back) when an id is
 * not a student of the trip.
 */
export async function applyAfternoonStartList(
  tx: Prisma.TransactionClient,
  run: { id: string; tripId: string; organizationId: string },
  studentIds: readonly string[],
  now: Date
): Promise<AttendanceOutcome> {
  const onTrip = await attendanceRepository.findTripStudents(tx, {
    tripId: run.tripId,
    organizationId: run.organizationId,
  });
  const onTripIds = new Set(onTrip.map((s) => s.studentId));
  const invalid = studentIds.filter((id) => !onTripIds.has(id));
  if (invalid.length > 0) {
    throw new BadRequestError("studentIds must be students of this trip", [
      { field: "studentIds", message: `Not on this trip: ${invalid.join(", ")}` },
    ]);
  }

  const riding = new Set(studentIds);
  const changes: AttendanceChange[] = onTrip.map((s) => ({
    studentId: s.studentId,
    name: s.student.name,
    pickupPointId: s.pickupPointId,
    status: riding.has(s.studentId) ? "toBeDropped" : "notRiding",
  }));
  const existing = await attendanceRepository.findMarks(tx, run.id, [...onTripIds]);
  await attendanceRepository.writeMarks(
    tx,
    run.id,
    changes,
    new Set(existing.map((e) => e.studentId)),
    now
  );
  const parentsByStudent = await notifyChanges(tx, run, changes);
  return { changes, parentsByStudent, markedAt: now };
}

async function loadDriverRun(organizationId: string, userId: string, runId: string) {
  const run = await attendanceRepository.findRunForUser(organizationId, runId, userId);
  if (!run) throw new NotFoundError("Trip not found");
  return run;
}

export const attendanceService = {
  /** POST /trip/pickup-point/boarding (§7.1). */
  async saveBoarding(
    organizationId: string,
    userId: string,
    runId: string,
    pickupPointId: string,
    studentIds: readonly string[]
  ) {
    const run = await loadDriverRun(organizationId, userId, runId);
    if (run.trip.rideType !== "morning") {
      throw new ConflictError("Boarding is only for morning trips");
    }
    if (run.status !== "inProgress") throw new ConflictError("Trip is not in progress");

    const now = new Date();
    const { assigned, outcome } = await prisma.$transaction(async (tx) => {
      // Locks the stop row: concurrent saves for this stop run one after the other.
      const marked = await tx.tripRunPickupPoint.updateMany({
        where: { runId, pickupPointId, status: "arrived" },
        data: { boardingSavedAt: now },
      });
      if (marked.count === 0) {
        throw new ConflictError("This pickup point is not the current arrived stop");
      }

      const assignedRows = await attendanceRepository.findTripStudents(tx, {
        tripId: run.tripId,
        organizationId: run.organizationId,
        pickupPointId,
      });
      const assignedIds = new Set(assignedRows.map((s) => s.studentId));
      const invalid = studentIds.filter((id) => !assignedIds.has(id));
      if (invalid.length > 0) {
        throw new BadRequestError("Every student must be assigned to this pickup point on this trip", [
          { field: "studentIds", message: `Not assigned to this stop: ${invalid.join(", ")}` },
        ]);
      }

      const boarded = new Set(studentIds);
      const previous = await attendanceRepository.findMarks(tx, runId, [...assignedIds]);
      const previousOf = new Map(previous.map((p) => [p.studentId, p.status]));
      const changes: AttendanceChange[] = assignedRows
        .map((s) => ({
          studentId: s.studentId,
          name: s.student.name,
          pickupPointId,
          status: (boarded.has(s.studentId) ? "boarded" : "absent") as AttendanceStatus,
        }))
        .filter((c) => previousOf.get(c.studentId) !== c.status);

      await attendanceRepository.writeMarks(tx, runId, changes, new Set(previousOf.keys()), now);
      const parentsByStudent = await notifyChanges(tx, run, changes);
      return {
        assigned: assignedRows,
        outcome: { changes, parentsByStudent, markedAt: now },
      };
    });

    kickPushDispatch();
    publishRealtime(buildAttendanceEvents({ ...run, rideType: "morning" }, outcome));
    publishTripStatus(runId, { pickupPointId, pickupPointStatus: "arrived" });

    const boarded = new Set(studentIds);
    return {
      tripId: runId,
      pickupPointId,
      boarded: assigned.filter((s) => boarded.has(s.studentId)).map((s) => ({ id: s.studentId, name: s.student.name })),
      absent: assigned.filter((s) => !boarded.has(s.studentId)).map((s) => ({ id: s.studentId, name: s.student.name })),
    };
  },

  /** POST /trip/students/arrived-home (§7.2). */
  async markArrivedHome(
    organizationId: string,
    userId: string,
    runId: string,
    studentIds: readonly string[]
  ) {
    const run = await loadDriverRun(organizationId, userId, runId);
    if (run.trip.rideType !== "afternoon") {
      throw new ConflictError("Arrived home is only for afternoon trips");
    }
    if (run.status !== "inProgress") throw new ConflictError("Trip is not in progress");

    const now = new Date();
    const outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.tripAttendance.findMany({
        where: {
          runId,
          studentId: { in: [...studentIds] },
          status: "toBeDropped",
          run: { status: "inProgress" },
        },
        select: { studentId: true, pickupPointId: true, student: { select: { name: true } } },
      });
      if (rows.length !== studentIds.length) {
        throw new ConflictError("Every student must currently be toBeDropped");
      }
      // Conditional: a concurrent call for the same student makes the count differ.
      const updated = await tx.tripAttendance.updateMany({
        where: { runId, studentId: { in: [...studentIds] }, status: "toBeDropped" },
        data: { status: "arrivedHome", markedAt: now },
      });
      if (updated.count !== studentIds.length) {
        throw new ConflictError("Every student must currently be toBeDropped");
      }
      const byId = new Map(rows.map((r) => [r.studentId, r]));
      const changes: AttendanceChange[] = studentIds.map((id) => ({
        studentId: id,
        name: byId.get(id)!.student.name,
        pickupPointId: byId.get(id)!.pickupPointId,
        status: "arrivedHome",
      }));
      const parentsByStudent = await notifyChanges(tx, run, changes);
      return { changes, parentsByStudent, markedAt: now };
    });

    kickPushDispatch();
    publishRealtime(buildAttendanceEvents({ ...run, rideType: "afternoon" }, outcome));
    publishTripStatus(runId, null);

    return {
      tripId: runId,
      arrivedHome: outcome.changes.map((c) => ({
        id: c.studentId,
        name: c.name,
        markedAt: now.toISOString(),
      })),
    };
  },

  /** Parent GET /attendance (§9.6): no Pro check; 404 when the child is not linked. */
  async listForParent(parentId: string, studentId: string, date: string) {
    if (!(await parentsRepository.isLinked(parentId, studentId))) {
      throw new NotFoundError("Child not found");
    }
    const rows = await attendanceRepository.findForStudentOnDate(studentId, date);
    return rows.map((r) => ({
      tripId: r.run.id,
      rideName: r.run.trip.rideName,
      rideNameAr: r.run.trip.rideNameAr ?? null,
      rideType: r.run.trip.rideType,
      date: r.run.date,
      status: r.status,
      pickupPointId: r.pickupPointId,
      pickupPointName: r.pickupPoint?.pickupPointName ?? null,
      pickupPointNameAr: r.pickupPoint?.pickupPointNameAr ?? null,
      markedAt: r.markedAt.toISOString(),
    }));
  },
};
