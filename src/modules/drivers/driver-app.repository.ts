import { Prisma, TripStatus } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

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
        organization: { select: { name: true } },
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
        organization: { select: { name: true } },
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
      status: { in: ["notStarted", "inProgress"] },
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
      select: { id: true, status: true },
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

  async transitionRunStatus(
    organizationId: string,
    userId: string,
    runId: string,
    fromStatus: TripStatus,
    toStatus: TripStatus,
    timestampField: "startedAt" | "endedAt",
    timestamp: Date
  ): Promise<number> {
    const res = await forTenant(organizationId).tripRun.updateMany({
      where: {
        id: runId,
        status: fromStatus,
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      data: {
        status: toStatus,
        [timestampField]: timestamp,
      },
    });
    return res.count;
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
