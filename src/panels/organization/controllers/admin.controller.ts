import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { adminsService } from "../../../modules/admins/admins.service";
import { getOrgId } from "./context";

export const organizationAdminController = {
  list: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await adminsService.list(orgId, (req.validatedQuery ?? {}) as {
      page?: number;
      limit?: number;
      search?: string;
    });
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await adminsService.getById(orgId, req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await adminsService.create(orgId, req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await adminsService.update(orgId, req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await adminsService.remove(orgId, req.params.id as string, req.user?.id);
    sendSuccess(res, data);
  }),
};
