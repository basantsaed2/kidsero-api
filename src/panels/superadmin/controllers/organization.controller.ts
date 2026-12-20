import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { organizationsService } from "../../../modules/organizations/organizations.service";

export const superadminOrganizationController = {
  list: handler(async (req, res) => {
    const data = await organizationsService.list(req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await organizationsService.getSchoolById(req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await organizationsService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await organizationsService.update(req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await organizationsService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
