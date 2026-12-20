import { isAboneh } from "../../../core/middlewares/org-kind.middleware";
import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { trackingService } from "../../../modules/tracking/tracking.service";
import { tripsService } from "../../../modules/trips/trips.service";
import { getOrgId } from "./context";

export const organizationTripController = {
  list: handler(async (req, res) => {
    const data = await tripsService.list(getOrgId(req), req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await tripsService.getById(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await tripsService.create(getOrgId(req), req.body, isAboneh(req));
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await tripsService.update(getOrgId(req), req.params.id as string, req.body, isAboneh(req));
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await tripsService.remove(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),

  track: handler(async (req, res) => {
    const data = await trackingService.getOrgTrack(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),

  alerts: handler(async (req, res) => {
    const q = (req.validatedQuery ?? req.query) as { pickupPointId?: string };
    const data = await trackingService.getOrgAlerts(
      getOrgId(req),
      req.params.id as string,
      q.pickupPointId
    );
    sendSuccess(res, data);
  }),
};
