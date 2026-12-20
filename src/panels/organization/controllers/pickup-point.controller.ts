import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { pickupPointsService } from "../../../modules/pickup-points/pickup-points.service";
import { getOrgId } from "./context";

export const organizationPickupPointController = {
  list: handler(async (req, res) => {
    const data = await pickupPointsService.list(getOrgId(req), req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await pickupPointsService.getById(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await pickupPointsService.create(getOrgId(req), req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await pickupPointsService.update(getOrgId(req), req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await pickupPointsService.remove(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),
};
