import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { zonesService } from "../../../modules/zones/zones.service";

export const superadminZoneController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await zonesService.list(null, req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await zonesService.getById(null, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await zonesService.create(req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await zonesService.update(null, req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await zonesService.remove(req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
