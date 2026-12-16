import { AbonehSubscriptionStatus, Prisma } from "@prisma/client";
import { ABONEH_ORG_TYPE_CODE } from "../../config/constants";
import { prisma } from "../../prisma/client";
import { openTripWhere } from "./aboneh-membership";

type Db = Prisma.TransactionClient | typeof prisma;

const vehicleSelect = { select: { id: true, busNum: true, maxSeats: true } } as const;
const driverSelect = { select: { id: true, name: true } } as const;

const subscriptionSelect = {
  id: true,
  status: true,
  price: true,
  createdAt: true,
  decidedAt: true,
  rejectReason: true,
  student: { select: { id: true, name: true, studentCode: true } },
  parent: { select: { id: true, name: true, phone: true } },
  driver: driverSelect,
  vehicle: vehicleSelect,
  trip: {
    select: {
      id: true,
      rideName: true,
      rideNameAr: true,
      driver: driverSelect,
      vehicle: vehicleSelect,
      _count: { select: { students: true } },
    },
  },
} satisfies Prisma.AbonehSubscriptionSelect;

export type SubscriptionRow = Prisma.AbonehSubscriptionGetPayload<{ select: typeof subscriptionSelect }>;

/** Trips a parent can join: an active Aboneh organization, and the trip still runs. */
const listedTripWhere = (today: string): Prisma.TripWhereInput => ({
  ...openTripWhere(today),
  price: { not: null },
  organization: { status: "active", orgType: { code: ABONEH_ORG_TYPE_CODE } },
});

export const abonehSubscriptionsRepository = {
  findListedTrips(today: string) {
    return prisma.trip.findMany({
      where: listedTripWhere(today),
      orderBy: [{ organizationId: "asc" }, { driverId: "asc" }, { startTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        rideName: true,
        rideNameAr: true,
        rideType: true,
        startTime: true,
        price: true,
        route: { select: { routeName: true, routeNameAr: true } },
        driver: { select: { id: true, name: true, phone: true, driverImage: true } },
        organization: { select: { id: true, name: true, nameAr: true } },
        vehicle: { select: { id: true, busNum: true, plateNum: true, maxSeats: true } },
        _count: { select: { students: true } },
      },
    });
  },

  findListedTrip(db: Db, tripId: string, today: string) {
    return db.trip.findFirst({
      where: { id: tripId, ...listedTripWhere(today) },
      select: {
        id: true,
        organizationId: true,
        price: true,
        vehicle: { select: { maxSeats: true } },
        _count: { select: { students: true } },
      },
    });
  },

  /** Pending or accepted subscriptions of the student on this trip. */
  countLive(db: Db, studentId: string, tripId: string) {
    return db.abonehSubscription.count({
      where: { studentId, tripId, status: { in: ["pending", "accepted"] } },
    });
  },

  create(db: Db, data: Prisma.AbonehSubscriptionUncheckedCreateInput) {
    return db.abonehSubscription.create({ data, select: subscriptionSelect });
  },

  /** Requests to join a trip of this organization (ride-offer subscriptions are not requests). */
  async listRequests(
    organizationId: string,
    opts: { status?: AbonehSubscriptionStatus | undefined; skip: number; take: number }
  ) {
    const where: Prisma.AbonehSubscriptionWhereInput = {
      organizationId,
      tripId: { not: null },
      ...(opts.status ? { status: opts.status } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.abonehSubscription.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: subscriptionSelect,
      }),
      prisma.abonehSubscription.count({ where }),
    ]);
    return { items, total };
  },

  /** Subscriptions of the parent's linked children, whichever guardian asked. */
  listForParent(
    parentId: string,
    opts: { studentId?: string | undefined; status?: AbonehSubscriptionStatus | undefined }
  ) {
    return prisma.abonehSubscription.findMany({
      where: {
        student: { parentLinks: { some: { parentId } } },
        ...(opts.studentId ? { studentId: opts.studentId } : {}),
        ...(opts.status ? { status: opts.status } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: subscriptionSelect,
    });
  },

  findRequest(organizationId: string, id: string) {
    return prisma.abonehSubscription.findFirst({
      where: { id, organizationId, tripId: { not: null } },
      select: { id: true, tripId: true, studentId: true, price: true },
    });
  },

  findRow(db: Db, id: string) {
    return db.abonehSubscription.findUniqueOrThrow({ where: { id }, select: subscriptionSelect });
  },

  /** Conditional on pending: the first decision wins. */
  async decide(db: Db, id: string, data: Prisma.AbonehSubscriptionUncheckedUpdateManyInput): Promise<number> {
    const res = await db.abonehSubscription.updateMany({ where: { id, status: "pending" }, data });
    return res.count;
  },

  /** Serializes everything that changes the seats of one trip. Must be the first statement. */
  async lockTrip(tx: Prisma.TransactionClient, tripId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM trips WHERE id = ${tripId} FOR UPDATE`;
  },

  findTripSeats(db: Db, tripId: string) {
    return db.trip.findUnique({
      where: { id: tripId },
      select: {
        isCanceled: true,
        vehicle: { select: { maxSeats: true } },
        _count: { select: { students: true } },
        organization: { select: { billingModel: true, percentage: true } },
      },
    });
  },
};
