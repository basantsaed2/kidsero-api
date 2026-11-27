import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { vehicleTypesService } from "../../../modules/vehicle-types/vehicle-types.service";

export const organizationVehicleTypeController = {
  async listActive(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await vehicleTypesService.listActiveForOrg();
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
