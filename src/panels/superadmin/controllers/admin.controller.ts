import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { adminsService } from "../../../modules/admins/admins.service";

export const superadminAdminController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminsService.list(null, (req.validatedQuery ?? {}) as {
        page?: number;
        limit?: number;
        search?: string;
      });
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminsService.getById(null, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminsService.create(null, req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminsService.update(null, req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminsService.remove(null, req.params.id as string, req.user?.id);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
