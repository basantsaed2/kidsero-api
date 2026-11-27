import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { settingsService } from "../../../modules/settings/settings.service";

export const superadminSettingsController = {
  async get(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await settingsService.get();
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await settingsService.create(req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await settingsService.update(req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async reset(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await settingsService.reset();
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
