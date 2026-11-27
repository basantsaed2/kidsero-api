import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendSuccess } from "../../../core/utils/response";
import { driverAppService } from "../../../modules/drivers/driver-app.service";

function getDriverContext(req: Request): { userId: string; organizationId: string } {
  if (!req.user?.id || !req.user.organizationId) {
    throw new UnauthorizedError("Driver context required");
  }
  return { userId: req.user.id, organizationId: req.user.organizationId };
}

export const driverProfileController = {
  async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId } = getDriverContext(req);
      const data = await driverAppService.getProfile(userId);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await driverAppService.updateProfile(organizationId, userId, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
