import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { driversService } from "../../../modules/drivers/drivers.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}

export const organizationDriverController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await driversService.list(getOrgId(req), "driver", req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await driversService.getById(getOrgId(req), "driver", req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await driversService.create(getOrgId(req), "driver", req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await driversService.update(
        getOrgId(req),
        "driver",
        req.params.id as string,
        req.body
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await driversService.remove(getOrgId(req), "driver", req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
