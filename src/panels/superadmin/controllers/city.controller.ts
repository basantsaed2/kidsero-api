import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { citiesService } from "../../../modules/cities/cities.service";

export const superadminCityController = {
  list: handler(async (req, res) => {
    const data = await citiesService.list(req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await citiesService.getById(req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await citiesService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await citiesService.update(req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await citiesService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
