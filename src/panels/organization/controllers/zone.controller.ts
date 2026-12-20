import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { zonesService } from "../../../modules/zones/zones.service";
import { getOrgId } from "./context";

export const organizationZoneController = {
  list: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await zonesService.list(orgId, req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await zonesService.getById(orgId, req.params.id as string);
    sendSuccess(res, data);
  }),

  update: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await zonesService.update(orgId, req.params.id as string, req.body);
    sendSuccess(res, data);
  }),
};
