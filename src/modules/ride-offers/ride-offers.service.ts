/**
 * Ride offers (contract v1.7 §22): the parent describes a ride, every Aboneh
 * organization may reply once, and the parent accepts one reply. Independent
 * drivers (§24) cannot reply yet: their accounts are not specified.
 */
import { RideOfferStatus } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { prisma } from "../../prisma/client";
import { platformFeeOf } from "../aboneh/aboneh-membership";
import { parentsRepository } from "../parents/parents.repository";
import { getTodayDate } from "../trips/trip-dates";
import { tripsRepository } from "../trips/trips.repository";
import { OfferRow, ReplyRow, rideOffersRepository as repo } from "./ride-offers.repository";
import {
  CreateRideOfferInput,
  CreateRideOfferReplyInput,
  ParentRideOfferListQuery,
  RideOfferListQuery,
} from "./ride-offers.schema";

const offerNotFound = () => new NotFoundError("Ride offer not found");
const replyNotFound = () => new NotFoundError("Reply not found");
const CLOSED_MESSAGE = "This ride offer is closed";

/** An open offer closes by itself when its date has passed. */
const statusOf = (offer: { status: RideOfferStatus; date: string }): RideOfferStatus =>
  offer.status === "open" && offer.date < getTodayDate() ? "closed" : offer.status;

const formatReply = (r: ReplyRow) => ({
  id: r.id,
  price: moneyToNumber(r.price),
  note: r.note ?? null,
  status: r.status,
  from: "organization" as const,
  organization: r.organization,
  driver: r.driver,
  vehicle: r.vehicle,
  createdAt: r.createdAt.toISOString(),
});

const formatOffer = (o: OfferRow) => ({
  id: o.id,
  status: statusOf(o),
  pickup: { address: o.pickupAddress, lat: o.pickupLat, lng: o.pickupLng },
  destination: { address: o.destinationAddress, lat: o.destinationLat, lng: o.destinationLng },
  suggestedPrice: moneyToNumber(o.suggestedPrice),
  date: o.date,
  time: o.time,
  createdAt: o.createdAt.toISOString(),
});

type ParentOffer = NonNullable<Awaited<ReturnType<typeof repo.findForParent>>>;

const formatParentOffer = (o: ParentOffer) => ({
  ...formatOffer(o),
  student: o.student,
  replies: o.replies.map(formatReply),
});

async function getForParent(parentId: string, id: string) {
  const offer = await repo.findForParent(parentId, id);
  if (!offer) throw offerNotFound();
  return formatParentOffer(offer);
}

export const rideOffersService = {
  getForParent,

  /** POST /api/parents/ride-offers */
  async create(parentId: string, input: CreateRideOfferInput) {
    if (!(await parentsRepository.isLinked(parentId, input.studentId))) {
      throw new NotFoundError("Child not found");
    }
    if (input.date < getTodayDate()) {
      throw new BadRequestError("Validation failed", [{ field: "date", message: "date must be today or later" }]);
    }
    const offer = await repo.create({
      parentId,
      studentId: input.studentId,
      pickupAddress: input.pickup.address,
      pickupLat: input.pickup.lat,
      pickupLng: input.pickup.lng,
      destinationAddress: input.destination.address,
      destinationLat: input.destination.lat,
      destinationLng: input.destination.lng,
      suggestedPrice: toDecimal(input.suggestedPrice),
      date: input.date,
      time: input.time,
    });
    return formatParentOffer(offer);
  },

  /** GET /api/parents/ride-offers (extension): the caller's own offers. */
  async listForParent(parentId: string, query: ParentRideOfferListQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await repo.listForParent(parentId, { studentId: query.studentId, skip, take: limit });
    return buildPaginatedResult(items.map(formatParentOffer), total, page, limit);
  },

  /**
   * GET /api/organization/ride-offers (extension: without it an organization
   * cannot find an offer to answer). The child and the parent are not shown.
   */
  async listForOrganization(organizationId: string, query: RideOfferListQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await repo.listForOrganization(organizationId, {
      today: getTodayDate(),
      skip,
      take: limit,
    });
    return buildPaginatedResult(
      items.map((o) => ({ ...formatOffer(o), myReply: o.replies[0] ? formatReply(o.replies[0]) : null })),
      total,
      page,
      limit
    );
  },

  /** POST /api/organization/ride-offers/{id}/replies */
  async reply(organizationId: string, id: string, input: CreateRideOfferReplyInput) {
    const [driver, vehicle] = await Promise.all([
      tripsRepository.findDriverInOrg(organizationId, input.driverId, "driver"),
      tripsRepository.findVehicleInOrg(organizationId, input.vehicleId),
    ]);
    const errors = [
      ...(driver ? [] : [{ field: "driverId", message: "Driver not found in organization" }]),
      ...(vehicle ? [] : [{ field: "vehicleId", message: "Vehicle not found in organization" }]),
    ];

    const reply = await prisma.$transaction(async (tx) => {
      await repo.lockOffer(tx, id);
      const offer = await repo.findOffer(tx, id);
      if (!offer) throw offerNotFound();
      if (errors.length > 0) throw new BadRequestError("Validation failed", errors);
      if (statusOf(offer) !== "open") throw new ConflictError(CLOSED_MESSAGE);
      if ((await repo.countReplies(tx, id, organizationId)) > 0) {
        throw new ConflictError("This organization already replied to this offer");
      }
      return repo.createReply(tx, {
        offerId: id,
        organizationId,
        driverId: input.driverId,
        vehicleId: input.vehicleId,
        price: toDecimal(input.price),
        note: input.note || null,
      });
    });
    return formatReply(reply);
  },

  /**
   * POST /api/parents/ride-offers/{id}/replies/{replyId}/accept. One transaction:
   * the offer and the reply are accepted, the other replies declined, and the
   * child gets an accepted Aboneh subscription at the reply price.
   */
  async acceptReply(parentId: string, id: string, replyId: string) {
    await prisma.$transaction(async (tx) => {
      await repo.lockOffer(tx, id);
      const offer = await repo.findOffer(tx, id);
      if (!offer || offer.parentId !== parentId) throw offerNotFound();
      const reply = await repo.findReply(tx, id, replyId);
      if (!reply) throw replyNotFound();
      if (statusOf(offer) !== "open") throw new ConflictError(CLOSED_MESSAGE);
      if (reply.status !== "pending") throw new ConflictError("This reply is no longer pending");
      if (reply.organization.status !== "active" || !reply.driverId || !reply.vehicleId) {
        throw new ConflictError("This reply is no longer available");
      }
      const linked = await tx.parentStudent.count({ where: { parentId, studentId: offer.studentId } });
      if (linked === 0) throw new NotFoundError("Child not found");

      await tx.rideOffer.update({ where: { id }, data: { status: "accepted" } });
      await repo.setReplyStatus(tx, { id: replyId }, "accepted");
      await repo.setReplyStatus(tx, { offerId: id, id: { not: replyId } }, "declined");
      await tx.abonehSubscription.create({
        data: {
          organizationId: reply.organizationId,
          studentId: offer.studentId,
          parentId,
          rideOfferId: id,
          driverId: reply.driverId,
          vehicleId: reply.vehicleId,
          status: "accepted",
          price: reply.price,
          decidedAt: new Date(),
          ...platformFeeOf(reply.price, reply.organization),
        },
      });
    });
    return getForParent(parentId, id);
  },

  /** POST /api/parents/ride-offers/{id}/replies/{replyId}/reject: the offer stays open. */
  async rejectReply(parentId: string, id: string, replyId: string) {
    const offer = await repo.findOffer(prisma, id);
    if (!offer || offer.parentId !== parentId) throw offerNotFound();
    if (!(await repo.findReply(prisma, id, replyId))) throw replyNotFound();
    const count = await repo.setReplyStatus(prisma, { id: replyId, offerId: id, status: "pending" }, "rejected");
    if (count === 0) throw new ConflictError("This reply is no longer pending");
    return getForParent(parentId, id);
  },
};
