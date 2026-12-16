import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { ParentAbonehSubscriptionQuery } from "../../../modules/aboneh/aboneh-subscriptions.schema";
import { abonehSubscriptionsService } from "../../../modules/aboneh/aboneh-subscriptions.service";
import { ParentRideOfferListQuery } from "../../../modules/ride-offers/ride-offers.schema";
import { rideOffersService } from "../../../modules/ride-offers/ride-offers.service";
import { schoolBusRequestsService } from "../../../modules/school-bus-requests/school-bus-requests.service";
import { getParentId } from "./context";

/** Aboneh in the parent app (contract v1.7 §21–§23, no Pro check). */
export const parentAbonehController = {
  listTrips: handler(async (_req, res) => {
    sendSuccess(res, await abonehSubscriptionsService.listTrips());
  }),
  listSubscriptions: handler(async (req, res) => {
    const query = (req.validatedQuery ?? {}) as ParentAbonehSubscriptionQuery;
    sendSuccess(res, await abonehSubscriptionsService.listForParent(getParentId(req), query));
  }),
  subscribe: handler(async (req, res) => {
    sendCreated(res, await abonehSubscriptionsService.request(getParentId(req), req.body));
  }),

  listRideOffers: handler(async (req, res) => {
    const query = (req.validatedQuery ?? {}) as ParentRideOfferListQuery;
    sendSuccess(res, await rideOffersService.listForParent(getParentId(req), query));
  }),
  createRideOffer: handler(async (req, res) => {
    sendCreated(res, await rideOffersService.create(getParentId(req), req.body));
  }),
  getRideOffer: handler(async (req, res) => {
    sendSuccess(res, await rideOffersService.getForParent(getParentId(req), req.params.id as string));
  }),
  acceptReply: handler(async (req, res) => {
    const { id, replyId } = req.params as { id: string; replyId: string };
    sendSuccess(res, await rideOffersService.acceptReply(getParentId(req), id, replyId));
  }),
  rejectReply: handler(async (req, res) => {
    const { id, replyId } = req.params as { id: string; replyId: string };
    sendSuccess(res, await rideOffersService.rejectReply(getParentId(req), id, replyId));
  }),

  listSchoolBusRequests: handler(async (req, res) => {
    sendSuccess(res, await schoolBusRequestsService.listPending(getParentId(req)));
  }),
  acceptSchoolBusRequest: handler(async (req, res) => {
    sendSuccess(res, await schoolBusRequestsService.accept(getParentId(req), req.params.id as string));
  }),
  rejectSchoolBusRequest: handler(async (req, res) => {
    sendSuccess(res, await schoolBusRequestsService.reject(getParentId(req), req.params.id as string));
  }),
};
