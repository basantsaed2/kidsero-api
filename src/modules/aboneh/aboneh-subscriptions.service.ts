/**
 * Aboneh trips and subscriptions (contract v1.7 §20, §21).
 *
 * A seat is a trip_students row of the trip. Everything that fills a seat locks
 * the trip row first, so a trip never holds more students than its vehicle.
 */
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { prisma } from "../../prisma/client";
import { parentsRepository } from "../parents/parents.repository";
import { studentIdentityRepository } from "../students/student-identity.repository";
import { getTodayDate } from "../trips/trip-dates";
import { platformFeeOf } from "./aboneh-membership";
import { abonehSubscriptionsRepository as repo, SubscriptionRow } from "./aboneh-subscriptions.repository";
import {
  CreateAbonehSubscriptionInput,
  ParentAbonehSubscriptionQuery,
  SubscriptionRequestListQuery,
} from "./aboneh-subscriptions.schema";

const NOT_PENDING_MESSAGE = "Subscription request is no longer pending";
export const NO_SEATS_MESSAGE = "This trip has no seats left";

const seatsLeft = (maxSeats: number, taken: number) => Math.max(0, maxSeats - taken);

/** The §20 request object. trip is null for a subscription created by a ride offer. */
export function formatSubscription(s: SubscriptionRow) {
  const driver = s.trip?.driver ?? s.driver;
  const vehicle = s.trip?.vehicle ?? s.vehicle;
  return {
    id: s.id,
    status: s.status,
    student: s.student,
    parent: s.parent,
    trip: s.trip
      ? {
          id: s.trip.id,
          rideName: s.trip.rideName,
          rideNameAr: s.trip.rideNameAr ?? null,
          price: moneyToNumber(s.price),
        }
      : null,
    driver: driver ? { id: driver.id, name: driver.name } : null,
    vehicle: vehicle
      ? {
          id: vehicle.id,
          busNum: vehicle.busNum,
          maxSeats: vehicle.maxSeats,
          availableSeats: s.trip ? seatsLeft(vehicle.maxSeats, s.trip._count.students) : null,
        }
      : null,
    // The agreed price: the only one of a ride-offer subscription.
    price: moneyToNumber(s.price),
    createdAt: s.createdAt.toISOString(),
    decidedAt: s.decidedAt ? s.decidedAt.toISOString() : null,
    rejectReason: s.rejectReason ?? null,
  };
}

type ListedTrip = Awaited<ReturnType<typeof repo.findListedTrips>>[number];

const formatListedTrip = (t: ListedTrip) => ({
  id: t.id,
  rideName: t.rideName,
  rideNameAr: t.rideNameAr ?? null,
  rideType: t.rideType,
  startTime: t.startTime,
  routeName: t.route.routeName,
  routeNameAr: t.route.routeNameAr ?? null,
  price: moneyToNumber(t.price!),
  availableSeats: seatsLeft(t.vehicle.maxSeats, t._count.students),
});

export const abonehSubscriptionsService = {
  /** GET /api/parents/aboneh: one item per driver and vehicle that have at least one trip. */
  async listTrips() {
    const groups = new Map<string, ListedTrip[]>();
    for (const t of await repo.findListedTrips(getTodayDate())) {
      const key = `${t.driver.id}:${t.vehicle.id}`;
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }
    return [...groups.values()].map((group) => {
      const { driver, vehicle, organization } = group[0]!;
      const trips = group.map(formatListedTrip);
      return {
        driver: {
          id: driver.id,
          name: driver.name,
          phone: driver.phone,
          image: fileStorage.getPublicUrl(driver.driverImage),
          // Independent drivers (§24) have no accounts yet: every driver is an organization's.
          kind: "organization" as const,
        },
        organization,
        // Seats are per trip; the vehicle shows those of its most open trip.
        vehicle: { ...vehicle, availableSeats: Math.max(...trips.map((t) => t.availableSeats)) },
        trips,
      };
    });
  },

  /** POST /api/parents/aboneh-subscriptions */
  async request(parentId: string, input: CreateAbonehSubscriptionInput) {
    if (!(await parentsRepository.isLinked(parentId, input.studentId))) {
      throw new NotFoundError("Child not found");
    }
    const row = await prisma.$transaction(async (tx) => {
      // Two requests for the same child are serialized: no duplicate pending request.
      await studentIdentityRepository.lockStudent(tx, input.studentId);
      const trip = await repo.findListedTrip(tx, input.tripId, getTodayDate());
      if (!trip || !trip.price) throw new NotFoundError("Trip not found");
      if ((await repo.countLive(tx, input.studentId, trip.id)) > 0) {
        throw new ConflictError("This student already has a subscription for this trip");
      }
      if (seatsLeft(trip.vehicle.maxSeats, trip._count.students) === 0) {
        throw new ConflictError(NO_SEATS_MESSAGE);
      }
      return repo.create(tx, {
        organizationId: trip.organizationId,
        studentId: input.studentId,
        parentId,
        tripId: trip.id,
        price: trip.price,
      });
    });
    return formatSubscription(row);
  },

  /** GET /api/parents/aboneh-subscriptions */
  async listForParent(parentId: string, query: ParentAbonehSubscriptionQuery) {
    if (query.studentId && !(await parentsRepository.isLinked(parentId, query.studentId))) {
      throw new NotFoundError("Child not found");
    }
    return (await repo.listForParent(parentId, query)).map(formatSubscription);
  },

  /** GET /api/organization/subscription-requests */
  async listRequests(organizationId: string, query: SubscriptionRequestListQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await repo.listRequests(organizationId, { status: query.status, skip, take: limit });
    return buildPaginatedResult(items.map(formatSubscription), total, page, limit);
  },

  /** POST /api/organization/subscription-requests/{id}/accept */
  async accept(organizationId: string, id: string) {
    const request = await repo.findRequest(organizationId, id);
    if (!request?.tripId) throw new NotFoundError("Subscription request not found");
    const { tripId, studentId, price } = request;

    const row = await prisma.$transaction(async (tx) => {
      await repo.lockTrip(tx, tripId);
      const trip = await repo.findTripSeats(tx, tripId);
      if (!trip || trip.isCanceled) throw new ConflictError("This trip is canceled");
      const accepted = await repo.decide(tx, id, {
        status: "accepted",
        decidedAt: new Date(),
        ...platformFeeOf(price, trip.organization),
      });
      if (accepted === 0) throw new ConflictError(NOT_PENDING_MESSAGE);
      if (seatsLeft(trip.vehicle.maxSeats, trip._count.students) === 0) {
        throw new ConflictError(NO_SEATS_MESSAGE);
      }
      await tx.tripStudent.createMany({ data: [{ tripId, studentId }], skipDuplicates: true });
      return repo.findRow(tx, id);
    });
    return formatSubscription(row);
  },

  /** POST /api/organization/subscription-requests/{id}/reject */
  async reject(organizationId: string, id: string, reason: string) {
    if (!(await repo.findRequest(organizationId, id))) {
      throw new NotFoundError("Subscription request not found");
    }
    const count = await repo.decide(prisma, id, {
      status: "rejected",
      rejectReason: reason,
      decidedAt: new Date(),
    });
    if (count === 0) throw new ConflictError(NOT_PENDING_MESSAGE);
    return formatSubscription(await repo.findRow(prisma, id));
  },
};
