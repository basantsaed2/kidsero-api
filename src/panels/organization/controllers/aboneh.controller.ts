import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { SubscriptionRequestListQuery } from "../../../modules/aboneh/aboneh-subscriptions.schema";
import { abonehSubscriptionsService } from "../../../modules/aboneh/aboneh-subscriptions.service";
import { driverWalletsService } from "../../../modules/driver-wallets/driver-wallets.service";
import { RideOfferListQuery } from "../../../modules/ride-offers/ride-offers.schema";
import { rideOffersService } from "../../../modules/ride-offers/ride-offers.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) throw new UnauthorizedError("Organization context required");
  return req.user.organizationId;
}

const idOf = (req: Request) => req.params.id as string;

/** Aboneh organization dashboard (contract v1.7 §20, §22). */
export const organizationAbonehController = {
  listRequests: handler(async (req, res) => {
    sendSuccess(
      res,
      await abonehSubscriptionsService.listRequests(getOrgId(req), (req.validatedQuery ?? {}) as SubscriptionRequestListQuery)
    );
  }),
  acceptRequest: handler(async (req, res) => {
    sendSuccess(res, await abonehSubscriptionsService.accept(getOrgId(req), idOf(req)));
  }),
  rejectRequest: handler(async (req, res) => {
    sendSuccess(res, await abonehSubscriptionsService.reject(getOrgId(req), idOf(req), req.body.reason));
  }),

  listRideOffers: handler(async (req, res) => {
    sendSuccess(
      res,
      await rideOffersService.listForOrganization(getOrgId(req), (req.validatedQuery ?? {}) as RideOfferListQuery)
    );
  }),
  replyToRideOffer: handler(async (req, res) => {
    sendCreated(res, await rideOffersService.reply(getOrgId(req), idOf(req), req.body));
  }),

  driverWallet: handler(async (req, res) => {
    sendSuccess(res, await driverWalletsService.get(getOrgId(req), idOf(req)));
  }),
  addDriverRevenue: handler(async (req, res) => {
    const actor = { panel: "organization" as const, id: req.user!.id };
    sendCreated(res, await driverWalletsService.addRevenue(actor, getOrgId(req), idOf(req), req.body, req.idempotency));
  }),
};
