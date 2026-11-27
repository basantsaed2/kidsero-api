import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { citiesService } from "../../../modules/cities/cities.service";

export const superadminCityController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await citiesService.list(req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await citiesService.getById(req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await citiesService.create(req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await citiesService.update(req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await citiesService.remove(req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
