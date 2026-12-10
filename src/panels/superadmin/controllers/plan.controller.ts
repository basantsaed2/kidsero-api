import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { plansService } from "../../../modules/plans/plans.service";

export const superadminPlanController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await plansService.list(req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async select(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await plansService.listForSelect());
    } catch (err) {
      next(err);
    }
  },

  async subscribers(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await plansService.listSubscribers());
    } catch (err) {
      next(err);
    }
  },

  async assignPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await plansService.assignPlan(req.body));
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await plansService.getById(req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await plansService.create(req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await plansService.update(req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await plansService.remove(req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
