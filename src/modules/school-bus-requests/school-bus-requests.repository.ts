import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { currentAbonehWhere } from "../aboneh/aboneh-membership";
import { createStudentNotifications, findLinkedParents } from "../../services/notifications/parent-notifications";

export interface TripStudentInput {
  studentId: string;
  pickupPointId: string | null;
}

const requestSelect = (today: string) =>
  ({
    id: true,
    status: true,
    studentId: true,
    student: { select: { id: true, name: true } },
    trip: {
      select: {
        id: true,
        rideName: true,
        rideNameAr: true,
        startDate: true,
        organization: { select: { id: true, name: true, nameAr: true } },
        // The next run; a trip whose runs are not generated yet falls back to startDate.
        runs: {
          where: { date: { gte: today }, status: { not: "canceled" } },
          orderBy: { date: "asc" },
          take: 1,
          select: { date: true },
        },
      },
    },
  }) satisfies Prisma.SchoolBusRequestSelect;

export const schoolBusRequestsRepository = {
  listPendingForParent(parentId: string, today: string) {
    return prisma.schoolBusRequest.findMany({
      where: { status: "pending", student: { parentLinks: { some: { parentId } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: requestSelect(today),
    });
  },

  findForParent(parentId: string, id: string, today: string) {
    return prisma.schoolBusRequest.findFirst({
      where: { id, student: { parentLinks: { some: { parentId } } } },
      select: requestSelect(today),
    });
  },

  findTarget(tx: Prisma.TransactionClient, id: string) {
    return tx.schoolBusRequest.findUniqueOrThrow({
      where: { id },
      select: {
        tripId: true,
        pickupPointId: true,
        trip: { select: { organizationId: true, isCanceled: true, organization: { select: { status: true } } } },
      },
    });
  },

  /** Conditional on pending: the first decision wins. */
  async decide(
    db: Prisma.TransactionClient | typeof prisma,
    id: string,
    data: Prisma.SchoolBusRequestUncheckedUpdateManyInput
  ): Promise<number> {
    const res = await db.schoolBusRequest.updateMany({ where: { id, status: "pending" }, data });
    return res.count;
  },

  /**
   * Splits the students a SCHOOL puts on one of its trips (§23), inside the trip
   * transaction. Returns those to seat now. A student who newly joins the trip
   * and rides Aboneh gets a pending request + a notification for every linked
   * parent instead of a seat. A pending request stays as it is while the school
   * keeps the student in the list, and is canceled when the student is left out.
   */
  async splitSchoolStudents(
    tx: Prisma.TransactionClient,
    params: {
      tripId: string;
      students: readonly TripStudentInput[];
      /** Students already seated on the trip: never asked again. */
      seatedIds: ReadonlySet<string>;
      today: string;
    }
  ): Promise<TripStudentInput[]> {
    const { tripId, students, seatedIds, today } = params;
    const pending = await tx.schoolBusRequest.findMany({
      where: { tripId, status: "pending" },
      select: { id: true, studentId: true, pickupPointId: true },
    });
    const wanted = new Map(students.map((s) => [s.studentId, s]));
    const dropped = pending.filter((p) => !wanted.has(p.studentId)).map((p) => p.id);
    if (dropped.length > 0) {
      await tx.schoolBusRequest.updateMany({
        where: { id: { in: dropped } },
        data: { status: "canceled", decidedAt: new Date() },
      });
    }
    for (const p of pending) {
      const next = wanted.get(p.studentId);
      if (next && next.pickupPointId !== p.pickupPointId) {
        await tx.schoolBusRequest.update({ where: { id: p.id }, data: { pickupPointId: next.pickupPointId } });
      }
    }

    const pendingIds = new Set(pending.map((p) => p.studentId));
    const joining = students.filter((s) => !seatedIds.has(s.studentId) && !pendingIds.has(s.studentId));
    const onAboneh = new Set(
      joining.length === 0
        ? []
        : (
            await tx.abonehSubscription.findMany({
              where: { studentId: { in: joining.map((s) => s.studentId) }, ...currentAbonehWhere(today) },
              select: { studentId: true },
            })
          ).map((s) => s.studentId)
    );

    const asked = joining.filter((s) => onAboneh.has(s.studentId));
    if (asked.length > 0) {
      const parents = await findLinkedParents(tx, asked.map((s) => s.studentId));
      for (const s of asked) {
        const request = await tx.schoolBusRequest.create({
          data: { tripId, studentId: s.studentId, pickupPointId: s.pickupPointId },
          select: { id: true },
        });
        await createStudentNotifications(
          tx,
          [
            {
              studentId: s.studentId,
              alertType: "schoolBusRequest",
              runId: null,
              tripId: null,
              pickupPointId: null,
              referenceId: request.id,
            },
          ],
          parents
        );
      }
    }
    return students.filter((s) => !pendingIds.has(s.studentId) && !onAboneh.has(s.studentId));
  },

  /** Pending requests end with the trip, or when the student leaves the school. */
  async cancelPending(tx: Prisma.TransactionClient, where: Prisma.SchoolBusRequestWhereInput): Promise<void> {
    await tx.schoolBusRequest.updateMany({
      where: { ...where, status: "pending" },
      data: { status: "canceled", decidedAt: new Date() },
    });
  },
};

export type SchoolBusRequestRow = NonNullable<
  Awaited<ReturnType<typeof schoolBusRequestsRepository.findForParent>>
>;
