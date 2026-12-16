import { Frequency, Prisma, RepeatType, RideType, TripStatus } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";
import { abonehSubscriptionsRepository } from "../aboneh/aboneh-subscriptions.repository";
import { assertSeatsFit, resolveAbonehStudents } from "../aboneh/aboneh-trip-students";
import { schoolBusRequestsRepository } from "../school-bus-requests/school-bus-requests.repository";
import { getTodayDate } from "./trip-dates";

const tripInclude = {
  driver: { select: { id: true, name: true } },
  coordinator: { select: { id: true, name: true } },
  vehicle: { select: { id: true, busNum: true, plateNum: true } },
  route: { select: { id: true, routeName: true, routeNameAr: true } },
  students: {
    include: {
      student: { select: { id: true, name: true, studentCode: true } },
    },
  },
  runs: {
    orderBy: { date: "asc" as const },
    select: {
      id: true,
      date: true,
      status: true,
      startedAt: true,
      endedAt: true,
    },
  },
  // Contract v1.7 §23: students waiting for a parent, or removed by one.
  schoolBusRequests: {
    where: { status: { in: ["pending", "rejected"] } },
    orderBy: { createdAt: "asc" as const },
    select: {
      status: true,
      pickupPointId: true,
      student: { select: { id: true, name: true, studentCode: true } },
    },
  },
} satisfies Prisma.TripInclude;

export type TripWithRelations = Prisma.TripGetPayload<{ include: typeof tripInclude }>;

/** Replaces the students of a trip with the list the organization sent (v1.7 §20, §23). */
async function writeStudents(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    tripId: string;
    students: Array<{ studentId: string; pickupPointId: string | null }>;
    aboneh: boolean;
    isNew: boolean;
  }
): Promise<void> {
  const { organizationId, tripId, students, aboneh, isNew } = params;
  if (isNew && students.length === 0) return;

  let seat;
  if (aboneh) {
    seat = await resolveAbonehStudents(tx, { organizationId, tripId, students });
  } else {
    const seated = isNew ? [] : await tx.tripStudent.findMany({ where: { tripId }, select: { studentId: true } });
    seat = await schoolBusRequestsRepository.splitSchoolStudents(tx, {
      tripId,
      students,
      seatedIds: new Set(seated.map((s) => s.studentId)),
      today: getTodayDate(),
    });
  }
  if (!isNew) {
    await tx.tripStudent.deleteMany({ where: { tripId, trip: { organizationId } } });
  }
  if (seat.length > 0) {
    await tx.tripStudent.createMany({
      data: seat.map((s) => ({ tripId, studentId: s.studentId, pickupPointId: s.pickupPointId })),
    });
  }
  if (aboneh && isNew) await assertSeatsFit(tx, tripId);
}

export const tripsRepository = {
  async findMany(
    organizationId: string,
    opts: {
      skip?: number;
      take?: number;
      search?: string | undefined;
      rideType?: RideType | undefined;
      driverId?: string | undefined;
      vehicleId?: string | undefined;
      startDate?: string | undefined;
      endDate?: string | undefined;
    }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = {};
    if (opts.rideType) where.rideType = opts.rideType;
    if (opts.driverId) where.driverId = opts.driverId;
    if (opts.vehicleId) where.vehicleId = opts.vehicleId;
    if (opts.startDate) where.startDate = { gte: opts.startDate };
    if (opts.endDate) {
      where.OR = [
        { endDate: { lte: opts.endDate } },
        { endDate: null, startDate: { lte: opts.endDate } },
      ];
    }
    if (opts.search) {
      const searchOr = [
        { rideName: { contains: opts.search } },
        { rideNameAr: { contains: opts.search } },
      ];
      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: searchOr }];
        delete where.OR;
      } else {
        where.OR = searchOr;
      }
    }

    const [items, total] = await Promise.all([
      db.trip.findMany({
        where,
        ...(opts.skip !== undefined ? { skip: opts.skip } : {}),
        ...(opts.take !== undefined ? { take: opts.take } : {}),
        orderBy: { createdAt: "desc" },
        include: tripInclude,
      }),
      db.trip.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string, id: string) {
    return forTenant(organizationId).trip.findFirst({
      where: { id },
      include: tripInclude,
    });
  },

  findDriverInOrg(organizationId: string, id: string, type: "driver" | "coordinator") {
    return forTenant(organizationId).driver.findFirst({
      where: { id, type },
      select: { id: true },
    });
  },

  findVehicleInOrg(organizationId: string, id: string) {
    return forTenant(organizationId).vehicle.findFirst({
      where: { id },
      select: { id: true },
    });
  },

  findRouteInOrg(organizationId: string, id: string) {
    return forTenant(organizationId).route.findFirst({
      where: { id },
      select: { id: true },
    });
  },

  async findRoutePickupPointIds(organizationId: string, routeId: string): Promise<string[]> {
    const route = await forTenant(organizationId).route.findFirst({
      where: { id: routeId },
      select: {
        routePickupPoints: {
          select: { pickupPointId: true },
        },
      },
    });
    return route ? route.routePickupPoints.map((rp) => rp.pickupPointId) : [];
  },

  async findStudentsInOrg(organizationId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await forTenant(organizationId).student.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },

  async createWithRuns(
    organizationId: string,
    data: {
      rideName: string;
      rideNameAr: string | null;
      rideType: RideType;
      frequency: Frequency;
      repeatType: RepeatType | null;
      startDate: string;
      endDate: string | null;
      startTime: string;
      driverId: string;
      coordinatorId: string | null;
      vehicleId: string;
      routeId: string;
      students: Array<{ studentId: string; pickupPointId: string | null }>;
      runDates: string[];
      /** Set for an Aboneh trip, null for a school trip. */
      price: Prisma.Decimal | null;
    }
  ) {
    return prisma.$transaction(async (tx) => {
      const created = await tx.trip.create({
        data: {
          organizationId,
          rideName: data.rideName,
          rideNameAr: data.rideNameAr,
          rideType: data.rideType,
          frequency: data.frequency,
          repeatType: data.repeatType,
          startDate: data.startDate,
          endDate: data.endDate,
          startTime: data.startTime,
          driverId: data.driverId,
          coordinatorId: data.coordinatorId,
          vehicleId: data.vehicleId,
          routeId: data.routeId,
          price: data.price,
        },
      });

      await writeStudents(tx, {
        organizationId,
        tripId: created.id,
        students: data.students,
        aboneh: data.price !== null,
        isNew: true,
      });

      if (data.runDates.length > 0) {
        await tx.tripRun.createMany({
          data: data.runDates.map((date) => ({
            organizationId,
            tripId: created.id,
            date,
            status: "notStarted",
            driverId: data.driverId,
            coordinatorId: data.coordinatorId,
          })),
          skipDuplicates: true,
        });
      }

      return tx.trip.findUniqueOrThrow({
        where: { id: created.id },
        include: tripInclude,
      });
    });
  },

  async ensureRunsForDates(
    organizationId: string,
    tripId: string,
    driverId: string,
    coordinatorId: string | null,
    dates: string[]
  ) {
    if (dates.length === 0) return;
    await prisma.tripRun.createMany({
      data: dates.map((date) => ({
        organizationId,
        tripId,
        date,
        status: "notStarted",
        driverId,
        coordinatorId,
      })),
      skipDuplicates: true,
    });
  },

  async updateScheduleAndRuns(
    organizationId: string,
    id: string,
    params: {
      tripData: Prisma.TripUncheckedUpdateInput;
      students?: Array<{ studentId: string; pickupPointId: string | null }> | undefined;
      driverIdForNotStarted?: string | undefined;
      coordinatorIdForNotStarted?: string | null | undefined;
      cancelNotStartedAfterDate?: string | undefined;
      cancelAllNotStarted?: boolean | undefined;
      newRunDates?: string[] | undefined;
      runDriverId: string;
      runCoordinatorId: string | null;
      /** Aboneh trip: its students come from subscriptions and must fit the vehicle. */
      aboneh?: boolean | undefined;
    }
  ) {
    return prisma.$transaction(async (tx) => {
      // Serializes student changes with subscription accepts and other edits.
      if (params.students !== undefined || params.aboneh) {
        await abonehSubscriptionsRepository.lockTrip(tx, id);
      }
      if (params.students !== undefined) {
        await writeStudents(tx, {
          organizationId,
          tripId: id,
          students: params.students,
          aboneh: params.aboneh ?? false,
          isNew: false,
        });
      }

      if (params.cancelAllNotStarted) {
        await tx.tripRun.updateMany({
          where: { tripId: id, organizationId, status: "notStarted" },
          data: { status: "canceled" },
        });
      } else if (params.cancelNotStartedAfterDate) {
        await tx.tripRun.updateMany({
          where: {
            tripId: id,
            organizationId,
            status: "notStarted",
            date: { gt: params.cancelNotStartedAfterDate },
          },
          data: { status: "canceled" },
        });
      }

      if (
        params.driverIdForNotStarted !== undefined ||
        params.coordinatorIdForNotStarted !== undefined
      ) {
        const runUpdate: Prisma.TripRunUncheckedUpdateManyInput = {};
        if (params.driverIdForNotStarted !== undefined) {
          runUpdate.driverId = params.driverIdForNotStarted;
        }
        if (params.coordinatorIdForNotStarted !== undefined) {
          runUpdate.coordinatorId = params.coordinatorIdForNotStarted;
        }
        await tx.tripRun.updateMany({
          where: { tripId: id, organizationId, status: "notStarted" },
          data: runUpdate,
        });
      }

      if (params.newRunDates && params.newRunDates.length > 0) {
        await tx.tripRun.createMany({
          data: params.newRunDates.map((date) => ({
            organizationId,
            tripId: id,
            date,
            status: "notStarted",
            driverId: params.runDriverId,
            coordinatorId: params.runCoordinatorId,
          })),
          skipDuplicates: true,
        });
      }

      const updated = await tx.trip.update({
        where: { id, organizationId },
        data: params.tripData,
        include: tripInclude,
      });
      if (params.aboneh) await assertSeatsFit(tx, id);
      return updated;
    });
  },

  async cancelTrip(organizationId: string, id: string) {
    await prisma.$transaction(async (tx) => {
      await tx.trip.update({
        where: { id, organizationId },
        data: { isCanceled: true },
      });
      await tx.tripRun.updateMany({
        where: { tripId: id, organizationId, status: "notStarted" },
        data: { status: "canceled" },
      });
      // Contract v1.7: nothing is left to wait for, and a canceled trip holds no Aboneh seat.
      await schoolBusRequestsRepository.cancelPending(tx, { tripId: id });
      await tx.abonehSubscription.updateMany({
        where: { tripId: id, organizationId, status: { in: ["pending", "accepted"] } },
        data: { status: "canceled" },
      });
    });
  },
};
