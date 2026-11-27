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

export const driverTripController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await driverAppService.listTrips(
        organizationId,
        userId,
        (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await driverAppService.getTripDetail(
        organizationId,
        userId,
        req.params.id as string
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async start(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await driverAppService.startTrip(organizationId, userId, req.body.tripId);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async end(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await driverAppService.endTrip(organizationId, userId, req.body.tripId);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async history(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await driverAppService.getHistory(organizationId, userId, req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
