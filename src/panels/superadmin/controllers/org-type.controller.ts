import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { orgTypesService } from "../../../modules/org-types/org-types.service";

export const superadminOrgTypeController = {
  list: handler(async (req, res) => {
    const data = await orgTypesService.list(req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await orgTypesService.getById(req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await orgTypesService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await orgTypesService.update(req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await orgTypesService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
