import { randomUUID } from "node:crypto";
import { AttendanceOutcome, applyAfternoonStartList } from "../attendance/attendance.service";
import { Prisma } from "@prisma/client";
import { ConflictError } from "../../core/errors/app-error";
import { organizationBrandSelect } from "../organizations/organization-brand";
import { prisma, forTenant } from "../../prisma/client";
import { createParentNotifications } from "../../services/notifications/parent-notifications";

const runListInclude = {
  trip: {
    select: {
      rideName: true,
      rideNameAr: true,
      rideType: true,
      startTime: true,
      route: { select: { routeName: true, routeNameAr: true } },
      vehicle: { select: { busNum: true, plateNum: true } },
      _count: { select: { students: true } },
    },
  },
} satisfies Prisma.TripRunInclude;

const runDetailInclude = {
  driver: { select: { id: true, name: true, phone: true } },
  coordinator: { select: { id: true, name: true, phone: true } },
  pickupPoints: {
    orderBy: { order: "asc" as const },
    include: {
      pickupPoint: {
        select: {
          id: true,
          pickupPointName: true,
          pickupPointNameAr: true,
          address: true,
          addressAr: true,
          lat: true,
          lng: true,
        },
      },
    },
  },
  trip: {
    include: {
      vehicle: { select: { id: true, busNum: true, plateNum: true, maxSeats: true } },
      route: {
        include: {
          routePickupPoints: {
            orderBy: { order: "asc" as const },
            include: {
              pickupPoint: {
                select: {
                  id: true,
                  pickupPointName: true,
                  pickupPointNameAr: true,
                  address: true,
                  addressAr: true,
                  lat: true,
                  lng: true,
                },
              },
            },
          },
        },
      },
      students: {
        include: {
          student: {
            select: {
              id: true,
              name: true,
              studentCode: true,
              grade: true,
              classroom: true,
              studentImage: true,
              parentNum: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.TripRunInclude;

export const driverAppRepository = {
  findProfile(driverId: string) {
    return prisma.driver.findUnique({
      where: { id: driverId },
      include: {
        organization: { select: organizationBrandSelect },
      },
    });
  },

  findByPhoneGlobal(phone: string) {
    return prisma.driver.findUnique({
      where: { phone },
      select: { id: true },
    });
  },

  updateProfile(
    organizationId: string,
    driverId: string,
    data: {
      name?: string;
      phone?: string;
      password?: string;
      driverImage?: string | null;
    }
  ) {
    return forTenant(organizationId).driver.update({
      where: { id: driverId },
      data,
      include: {
        organization: { select: organizationBrandSelect },
      },
    });
  },

  findUnlimitedTripsForUser(organizationId: string, userId: string) {
    return forTenant(organizationId).trip.findMany({
      where: {
        isCanceled: false,
        frequency: "repeat",
        repeatType: "unlimited",
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      select: {
        id: true,
        startDate: true,
        driverId: true,
        coordinatorId: true,
        runs: { select: { date: true } },
      },
    });
  },

  createRunsIdempotent(
    organizationId: string,
    rows: Array<{
      tripId: string;
      date: string;
      driverId: string;
      coordinatorId: string | null;
    }>
  ) {
    if (rows.length === 0) return Promise.resolve({ count: 0 });
    return prisma.tripRun.createMany({
      data: rows.map((r) => ({
        organizationId,
        tripId: r.tripId,
        date: r.date,
        status: "notStarted",
        driverId: r.driverId,
        coordinatorId: r.coordinatorId,
      })),
      skipDuplicates: true,
    });
  },

  findActiveRunsForUser(
    organizationId: string,
    userId: string,
    opts: { startDate?: string | undefined; endDate?: string | undefined }
  ) {
    const where: Record<string, unknown> = {
      //status: { in: ["notStarted", "inProgress"] },
      OR: [{ driverId: userId }, { coordinatorId: userId }],
    };
    if (opts.startDate || opts.endDate) {
      where.date = {
        ...(opts.startDate ? { gte: opts.startDate } : {}),
        ...(opts.endDate ? { lte: opts.endDate } : {}),
      };
    }

    return forTenant(organizationId).tripRun.findMany({
      where,
      orderBy: [{ date: "asc" }, { trip: { startTime: "asc" } }],
      include: runListInclude,
    });
  },

  findRunDetailForUser(organizationId: string, userId: string, runId: string) {
    return forTenant(organizationId).tripRun.findFirst({
      where: {
        id: runId,
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      include: runDetailInclude,
    });
  },

  findRunBasicForUser(organizationId: string, userId: string, runId: string) {
    return forTenant(organizationId).tripRun.findFirst({
      where: {
        id: runId,
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      select: { id: true, status: true, tripId: true, trip: { select: { rideType: true } } },
    });
  },

  findUserInProgressRun(organizationId: string, userId: string) {
    return forTenant(organizationId).tripRun.findFirst({
      where: {
        status: "inProgress",
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      select: { id: true },
    });
  },

  async startRunTransaction(
    organizationId: string,
    userId: string,
    runId: string,
    now: Date,
    /** Afternoon trips (§7.2): the students taken home. Undefined on morning trips. */
    afternoonStudentIds?: readonly string[]
  ): Promise<{
    started: boolean;
    currentPickupPointId: string | null;
    attendance?: AttendanceOutcome | null;
    tripId?: string | null;
  }> {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.tripRun.updateMany({
        where: {
          id: runId,
          organizationId,
          status: "notStarted",
          OR: [{ driverId: userId }, { coordinatorId: userId }],
        },
        data: {
          status: "inProgress",
          startedAt: now,
        },
      });
      if (updated.count === 0) {
        return { started: false, currentPickupPointId: null, attendance: null, tripId: null };
      }

      const run = await tx.tripRun.findUniqueOrThrow({
        where: { id: runId },
        select: {
          tripId: true,
          trip: {
            select: {
              route: {
                select: {
                  routePickupPoints: {
                    orderBy: { order: "asc" },
                    select: { pickupPointId: true, order: true },
                  },
                },
              },
              students: {
                select: { studentId: true, pickupPointId: true },
              },
            },
          },
        },
      });

      // Contract v1.3 §7.2: toBeDropped / notRiding marks (+ absent notifications).
      const attendance = afternoonStudentIds
        ? await applyAfternoonStartList(
            tx,
            { id: runId, tripId: run.tripId, organizationId },
            afternoonStudentIds,
            now
          )
        : null;

      const stops = run.trip.route.routePickupPoints;
      if (stops.length === 0) {
        return { started: true, currentPickupPointId: null, attendance, tripId: run.tripId };
      }

      await tx.tripRunPickupPoint.createMany({
        data: stops.map((s, idx) => ({
          runId,
          pickupPointId: s.pickupPointId,
          order: s.order,
          status: idx === 0 ? ("approaching" as const) : ("pending" as const),
        })),
        skipDuplicates: true,
      });

      const firstStopId = stops[0]!.pickupPointId;
      const studentsForFirst = run.trip.students
        .filter((s) => s.pickupPointId === firstStopId)
        .map((s) => s.studentId);

      await tx.tripAlert.create({
        data: {
          runId,
          tripId: run.tripId,
          pickupPointId: firstStopId,
          alertType: "approaching",
          students: {
            create: studentsForFirst.map((studentId) => ({
              id: randomUUID(),
              studentId,
            })),
          },
        },
      });

      // Parent app (contract v2 §4.7): driverComing for children whose stop is order 1.
      await createParentNotifications(tx, {
        organizationId,
        tripId: run.tripId,
        runId,
        event: { kind: "start", firstStop: { pickupPointId: firstStopId, order: stops[0]!.order } },
      });

      return { started: true, currentPickupPointId: firstStopId, attendance, tripId: run.tripId };
    });
  },

  async endRunTransaction(
    organizationId: string,
    userId: string,
    runId: string,
    now: Date
  ): Promise<number> {
    return prisma.$transaction(async (tx) => {
      const incompleteStops = await tx.tripRunPickupPoint.count({
        where: { runId, status: { not: "completed" } },
      });
      if (incompleteStops > 0) {
        throw new ConflictError("All pickup points must be completed before ending the trip");
      }

      const res = await tx.tripRun.updateMany({
        where: {
          id: runId,
          organizationId,
          status: "inProgress",
          OR: [{ driverId: userId }, { coordinatorId: userId }],
        },
        data: {
          status: "finished",
          endedAt: now,
        },
      });
      return res.count;
    });
  },

  async findHistoryRunsForUser(
    organizationId: string,
    userId: string,
    opts: {
      skip: number;
      take: number;
      startDate?: string | undefined;
      endDate?: string | undefined;
    }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = {
      status: { in: ["finished", "canceled"] },
      OR: [{ driverId: userId }, { coordinatorId: userId }],
    };
    if (opts.startDate || opts.endDate) {
      where.date = {
        ...(opts.startDate ? { gte: opts.startDate } : {}),
        ...(opts.endDate ? { lte: opts.endDate } : {}),
      };
    }

    const [items, total] = await Promise.all([
      db.tripRun.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: runListInclude,
      }),
      db.tripRun.count({ where }),
    ]);

    return { items, total };
  },
};
