import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { rolesService } from "../../../modules/roles/roles.service";

export const superadminRoleController = {
  permissions: handler(async (_req, res) => {
    sendSuccess(res, rolesService.getAssignablePermissions(null));
  }),

  list: handler(async (req, res) => {
    const data = await rolesService.list(null, (req.validatedQuery ?? {}) as {
      page?: number;
      limit?: number;
      search?: string;
    });
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await rolesService.getById(null, req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await rolesService.create(null, req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await rolesService.update(null, req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await rolesService.remove(null, req.params.id as string);
    sendSuccess(res, data);
  }),
};
