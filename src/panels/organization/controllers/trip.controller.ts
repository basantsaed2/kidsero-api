import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { isAboneh } from "../../../core/middlewares/org-kind.middleware";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { trackingService } from "../../../modules/tracking/tracking.service";
import { tripsService } from "../../../modules/trips/trips.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}

export const organizationTripController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await tripsService.list(getOrgId(req), req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await tripsService.getById(getOrgId(req), req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await tripsService.create(getOrgId(req), req.body, isAboneh(req));
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await tripsService.update(getOrgId(req), req.params.id as string, req.body, isAboneh(req));
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await tripsService.remove(getOrgId(req), req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async track(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await trackingService.getOrgTrack(getOrgId(req), req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async alerts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = (req.validatedQuery ?? req.query) as { pickupPointId?: string };
      const data = await trackingService.getOrgAlerts(
        getOrgId(req),
        req.params.id as string,
        q.pickupPointId
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
