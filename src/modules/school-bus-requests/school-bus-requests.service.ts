/**
 * School trip while the child is on Aboneh (contract v1.7 §23).
 *
 * The parent decides. Accept seats the child on the school trip and cancels the
 * Aboneh subscription; reject leaves the Aboneh as it is. The school never
 * learns why it had to ask, and the Aboneh organization is never told.
 */
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { prisma } from "../../prisma/client";
import { studentIdentityRepository } from "../students/student-identity.repository";
import { getTodayDate } from "../trips/trip-dates";
import { SchoolBusRequestRow, schoolBusRequestsRepository as repo } from "./school-bus-requests.repository";

const NOT_PENDING_MESSAGE = "School bus request is no longer pending";

function format(r: SchoolBusRequestRow) {
  return {
    id: r.id,
    status: r.status,
    student: r.student,
    organization: r.trip.organization,
    trip: {
      id: r.trip.id,
      rideName: r.trip.rideName,
      rideNameAr: r.trip.rideNameAr ?? null,
      date: r.trip.runs[0]?.date ?? r.trip.startDate,
    },
  };
}

async function getForParent(parentId: string, id: string): Promise<SchoolBusRequestRow> {
  const row = await repo.findForParent(parentId, id, getTodayDate());
  if (!row) throw new NotFoundError("School bus request not found");
  return row;
}

export const schoolBusRequestsService = {
  /** GET /api/parents/school-bus-requests: pending requests of the linked children. */
  async listPending(parentId: string) {
    return (await repo.listPendingForParent(parentId, getTodayDate())).map(format);
  },

  /** POST /api/parents/school-bus-requests/{id}/accept */
  async accept(parentId: string, id: string) {
    const existing = await getForParent(parentId, id);
    const { studentId } = existing;

    const outcome = await prisma.$transaction(async (tx) => {
      // Same first lock as a transfer: the student cannot leave the school meanwhile.
      const student = await studentIdentityRepository.lockStudent(tx, studentId);
      const now = new Date();
      const claimed = await repo.decide(tx, id, { status: "accepted", decidedAt: now, decidedByParentId: parentId });
      if (claimed === 0) throw new ConflictError(NOT_PENDING_MESSAGE);

      const { tripId, pickupPointId, trip } = await repo.findTarget(tx, id);
      if (
        trip.isCanceled ||
        trip.organization.status !== "active" ||
        student?.organizationId !== trip.organizationId
      ) {
        await tx.schoolBusRequest.update({
          where: { id },
          data: { status: "canceled", decidedByParentId: null },
        });
        return "canceled" as const;
      }

      const subscriptions = await tx.abonehSubscription.findMany({
        where: { studentId, status: "accepted" },
        select: { id: true, organizationId: true },
      });
      if (subscriptions.length > 0) {
        const organizationId = { in: subscriptions.map((s) => s.organizationId) };
        const riding = await tx.tripStudent.count({
          where: { studentId, trip: { organizationId, runs: { some: { status: "inProgress" } } } },
        });
        if (riding > 0) throw new ConflictError("The child is on a trip in progress, please try again later");
        // Frees every seat the child has with these Aboneh organizations.
        await tx.tripStudent.deleteMany({ where: { studentId, trip: { organizationId } } });
        await tx.abonehSubscription.updateMany({
          where: { id: { in: subscriptions.map((s) => s.id) } },
          data: { status: "canceled" },
        });
      }
      await tx.tripStudent.createMany({ data: [{ tripId, studentId, pickupPointId }], skipDuplicates: true });
      return "accepted" as const;
    });

    if (outcome === "canceled") {
      throw new ConflictError("The school trip is no longer available; the request was canceled");
    }
    return format(await getForParent(parentId, id));
  },

  /** POST /api/parents/school-bus-requests/{id}/reject: the Aboneh subscription stays. */
  async reject(parentId: string, id: string) {
    await getForParent(parentId, id);
    const count = await repo.decide(prisma, id, {
      status: "rejected",
      decidedAt: new Date(),
      decidedByParentId: parentId,
    });
    if (count === 0) throw new ConflictError(NOT_PENDING_MESSAGE);
    return format(await getForParent(parentId, id));
  },
};
