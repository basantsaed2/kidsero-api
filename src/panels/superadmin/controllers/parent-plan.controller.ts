import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { parentPlansService } from "../../../modules/parent-plans/parent-plans.service";
import { ParentPlanListQuery } from "../../../modules/parent-plans/parent-plans.schema";

export const superadminParentPlanController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentPlansService.list((req.validatedQuery ?? req.query) as ParentPlanListQuery));
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentPlansService.getById(req.params.id as string));
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendCreated(res, await parentPlansService.create(req.body));
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentPlansService.update(req.params.id as string, req.body));
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentPlansService.remove(req.params.id as string));
    } catch (err) {
      next(err);
    }
  },
};
