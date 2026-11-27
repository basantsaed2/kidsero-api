import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { pickupPointsService } from "../../../modules/pickup-points/pickup-points.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}

export const organizationPickupPointController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await pickupPointsService.list(getOrgId(req), req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await pickupPointsService.getById(getOrgId(req), req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await pickupPointsService.create(getOrgId(req), req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await pickupPointsService.update(getOrgId(req), req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await pickupPointsService.remove(getOrgId(req), req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
