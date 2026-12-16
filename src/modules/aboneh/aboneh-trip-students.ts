import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError } from "../../core/errors/app-error";

export interface TripStudentInput {
  studentId: string;
  pickupPointId: string | null;
}

/**
 * The final student list of an Aboneh trip (contract v1.7 §20), inside the trip
 * transaction. An Aboneh organization does not choose students: subscribers of
 * the trip always stay on it, so its list can only set their pickup points and
 * place children who came from an accepted ride offer (they have no trip yet).
 */
export async function resolveAbonehStudents(
  tx: Prisma.TransactionClient,
  params: { organizationId: string; tripId: string; students: readonly TripStudentInput[] }
): Promise<TripStudentInput[]> {
  const { organizationId, tripId, students } = params;
  const subscriptions = await tx.abonehSubscription.findMany({
    where: { organizationId, status: "accepted", OR: [{ tripId }, { tripId: null }] },
    select: { studentId: true, tripId: true },
  });
  const allowed = new Set(subscriptions.map((s) => s.studentId));
  if (students.some((s) => !allowed.has(s.studentId))) {
    throw new BadRequestError("Validation failed", [
      { field: "students", message: "One or more students have no accepted subscription for this trip" },
    ]);
  }

  const listed = new Set(students.map((s) => s.studentId));
  const subscribers = new Set(subscriptions.filter((s) => s.tripId !== null).map((s) => s.studentId));
  const seated = await tx.tripStudent.findMany({
    where: { tripId },
    select: { studentId: true, pickupPointId: true },
  });
  return [...students, ...seated.filter((s) => subscribers.has(s.studentId) && !listed.has(s.studentId))];
}

/** 409 when the trip's students do not fit its vehicle. */
export async function assertSeatsFit(tx: Prisma.TransactionClient, tripId: string): Promise<void> {
  const trip = await tx.trip.findUniqueOrThrow({
    where: { id: tripId },
    select: { vehicle: { select: { maxSeats: true } }, _count: { select: { students: true } } },
  });
  if (trip._count.students > trip.vehicle.maxSeats) {
    throw new ConflictError("The vehicle does not have enough seats for the students of this trip");
  }
}
