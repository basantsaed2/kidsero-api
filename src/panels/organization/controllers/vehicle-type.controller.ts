import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { vehicleTypesService } from "../../../modules/vehicle-types/vehicle-types.service";

export const organizationVehicleTypeController = {
  listActive: handler(async (_req, res) => {
    const data = await vehicleTypesService.listActiveForOrg();
    sendSuccess(res, data);
  }),
};
