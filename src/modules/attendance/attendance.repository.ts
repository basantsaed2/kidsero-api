import { AttendanceStatus, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { riderOfOrganizationWhere } from "../aboneh/aboneh-membership";

export interface AttendanceWrite {
  studentId: string;
  status: AttendanceStatus;
  pickupPointId: string | null;
}

export const attendanceRepository = {
  /** Run assigned to this driver/coordinator in this organization (404 otherwise). */
  findRunForUser(organizationId: string, runId: string, userId: string) {
    return prisma.tripRun.findFirst({
      where: { id: runId, organizationId, OR: [{ driverId: userId }, { coordinatorId: userId }] },
      select: {
        id: true,
        status: true,
        tripId: true,
        organizationId: true,
        trip: { select: { rideType: true } },
      },
    });
  },

  /** Students of the trip that currently ride with its organization (optionally one stop). */
  findTripStudents(
    tx: Prisma.TransactionClient,
    params: { tripId: string; organizationId: string; pickupPointId?: string }
  ) {
    return tx.tripStudent.findMany({
      where: {
        tripId: params.tripId,
        ...(params.pickupPointId ? { pickupPointId: params.pickupPointId } : {}),
        student: riderOfOrganizationWhere(params.organizationId),
      },
      select: { studentId: true, pickupPointId: true, student: { select: { name: true } } },
      orderBy: { student: { name: "asc" } },
    });
  },

  findMarks(tx: Prisma.TransactionClient, runId: string, studentIds: readonly string[]) {
    if (studentIds.length === 0) return Promise.resolve([]);
    return tx.tripAttendance.findMany({
      where: { runId, studentId: { in: [...studentIds] } },
      select: { studentId: true, status: true, pickupPointId: true, markedAt: true },
    });
  },

  /**
   * Writes the given marks (one row per (run, student)). Existing rows are
   * updated per status group, new rows are created. Callers serialize writes
   * for the same students (stop row lock / conditional updates).
   */
  async writeMarks(
    tx: Prisma.TransactionClient,
    runId: string,
    marks: readonly AttendanceWrite[],
    existingStudentIds: ReadonlySet<string>,
    markedAt: Date
  ): Promise<void> {
    const toUpdate = marks.filter((m) => existingStudentIds.has(m.studentId));
    const toCreate = marks.filter((m) => !existingStudentIds.has(m.studentId));

    const byStatus = new Map<AttendanceStatus, string[]>();
    for (const m of toUpdate) byStatus.set(m.status, [...(byStatus.get(m.status) ?? []), m.studentId]);
    for (const [status, ids] of byStatus) {
      await tx.tripAttendance.updateMany({
        where: { runId, studentId: { in: ids } },
        data: { status, markedAt },
      });
    }
    if (toCreate.length > 0) {
      await tx.tripAttendance.createMany({
        data: toCreate.map((m) => ({
          runId,
          studentId: m.studentId,
          pickupPointId: m.pickupPointId,
          status: m.status,
          markedAt,
        })),
      });
    }
  },

  /** Parent GET /attendance: marks of one student on runs of one date. */
  findForStudentOnDate(studentId: string, date: string) {
    return prisma.tripAttendance.findMany({
      where: { studentId, run: { date } },
      orderBy: [{ run: { trip: { startTime: "asc" } } }, { markedAt: "asc" }],
      select: {
        status: true,
        markedAt: true,
        pickupPointId: true,
        pickupPoint: { select: { pickupPointName: true, pickupPointNameAr: true } },
        run: {
          select: {
            id: true,
            date: true,
            trip: { select: { rideName: true, rideNameAr: true, rideType: true } },
          },
        },
      },
    });
  },
};
