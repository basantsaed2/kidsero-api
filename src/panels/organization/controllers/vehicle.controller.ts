import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { vehiclesService } from "../../../modules/vehicles/vehicles.service";
import { getOrgId } from "./context";

export const organizationVehicleController = {
  list: handler(async (req, res) => {
    const data = await vehiclesService.list(getOrgId(req), req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await vehiclesService.getById(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await vehiclesService.create(getOrgId(req), req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await vehiclesService.update(getOrgId(req), req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await vehiclesService.remove(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),
};
