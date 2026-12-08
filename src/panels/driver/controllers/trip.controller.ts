import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendSuccess } from "../../../core/utils/response";
import { driverAppService } from "../../../modules/drivers/driver-app.service";
import { trackingService } from "../../../modules/tracking/tracking.service";
import { attendanceService } from "../../../modules/attendance/attendance.service";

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
      const data = await driverAppService.startTrip(
        organizationId,
        userId,
        req.body.tripId,
        req.body.studentIds
      );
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

  async track(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await trackingService.getDriverTrack(
        organizationId,
        userId,
        req.params.id as string
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async alerts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const q = (req.validatedQuery ?? req.query) as { pickupPointId?: string };
      const data = await trackingService.getDriverAlerts(
        organizationId,
        userId,
        req.params.id as string,
        q.pickupPointId
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async arrive(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await trackingService.arriveStop(
        organizationId,
        userId,
        req.body.tripId,
        req.body.pickupPointId
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async complete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await trackingService.completeStop(
        organizationId,
        userId,
        req.body.tripId,
        req.body.pickupPointId
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async boarding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await attendanceService.saveBoarding(
        organizationId,
        userId,
        req.body.tripId,
        req.body.pickupPointId,
        req.body.studentIds
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async arrivedHome(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, organizationId } = getDriverContext(req);
      const data = await attendanceService.markArrivedHome(
        organizationId,
        userId,
        req.body.tripId,
        req.body.studentIds
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
