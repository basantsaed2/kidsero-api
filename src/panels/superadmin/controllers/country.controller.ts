import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { countriesService } from "../../../modules/countries/countries.service";

export const superadminCountryController = {
  list: handler(async (req, res) => {
    const data = await countriesService.list(req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await countriesService.getById(req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await countriesService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await countriesService.update(req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await countriesService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
