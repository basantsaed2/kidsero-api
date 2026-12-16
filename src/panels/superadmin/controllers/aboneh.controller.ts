import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { AbonehListQuery } from "../../../modules/aboneh/aboneh-organizations.schema";
import { abonehOrganizationsService } from "../../../modules/aboneh/aboneh-organizations.service";

/** /api/superadmin/aboneh (contract v1.7 §19). */
export const superadminAbonehController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await abonehOrganizationsService.list((req.validatedQuery ?? {}) as AbonehListQuery));
  }),
  getById: handler(async (req, res) => {
    sendSuccess(res, await abonehOrganizationsService.getById(req.params.id as string));
  }),
  create: handler(async (req, res) => {
    sendCreated(res, await abonehOrganizationsService.create(req.body));
  }),
  update: handler(async (req, res) => {
    sendSuccess(res, await abonehOrganizationsService.update(req.params.id as string, req.body));
  }),
  remove: handler(async (req, res) => {
    sendSuccess(res, await abonehOrganizationsService.remove(req.params.id as string));
  }),
};
