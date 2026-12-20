import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { zonesService } from "../../../modules/zones/zones.service";

export const superadminZoneController = {
  list: handler(async (req, res) => {
    const data = await zonesService.list(null, req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await zonesService.getById(null, req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await zonesService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await zonesService.update(null, req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await zonesService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
