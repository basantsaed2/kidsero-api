import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { adminsService } from "../../../modules/admins/admins.service";

export const superadminAdminController = {
  list: handler(async (req, res) => {
    const data = await adminsService.list(null, (req.validatedQuery ?? {}) as {
      page?: number;
      limit?: number;
      search?: string;
    });
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await adminsService.getById(null, req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await adminsService.create(null, req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await adminsService.update(null, req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await adminsService.remove(null, req.params.id as string, req.user?.id);
    sendSuccess(res, data);
  }),
};
