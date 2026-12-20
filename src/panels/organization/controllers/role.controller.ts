import { isAboneh } from "../../../core/middlewares/org-kind.middleware";
import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { rolesService } from "../../../modules/roles/roles.service";
import { getOrgId } from "./context";

export const organizationRoleController = {
  permissions: handler(async (req, res) => {
    sendSuccess(res, rolesService.getAssignablePermissions(getOrgId(req), isAboneh(req)));
  }),

  list: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await rolesService.list(orgId, (req.validatedQuery ?? {}) as {
      page?: number;
      limit?: number;
      search?: string;
    });
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await rolesService.getById(orgId, req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await rolesService.create(orgId, req.body, isAboneh(req));
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await rolesService.update(orgId, req.params.id as string, req.body, isAboneh(req));
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const orgId = getOrgId(req);
    const data = await rolesService.remove(orgId, req.params.id as string);
    sendSuccess(res, data);
  }),
};
