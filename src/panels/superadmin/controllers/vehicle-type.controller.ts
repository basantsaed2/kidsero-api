import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { vehicleTypesService } from "../../../modules/vehicle-types/vehicle-types.service";

export const superadminVehicleTypeController = {
  list: handler(async (req, res) => {
    const data = await vehicleTypesService.list(req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await vehicleTypesService.getById(req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await vehicleTypesService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await vehicleTypesService.update(req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await vehicleTypesService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
