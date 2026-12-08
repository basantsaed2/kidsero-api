import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { parentPlansService } from "../../../modules/parent-plans/parent-plans.service";
import { subscriptionsService } from "../../../modules/subscriptions/subscriptions.service";
import { getParentId } from "./context";

export const parentSubscriptionController = {
  /** GET /api/parents/parent-plans: active plans, no pro check. */
  async listPlans(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentPlansService.listActiveForParent());
    } catch (err) {
      next(err);
    }
  },

  /** POST /api/parents/subscribe. */
  async subscribe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendCreated(res, await subscriptionsService.subscribe(getParentId(req), req.body));
    } catch (err) {
      next(err);
    }
  },

  /** GET /api/parents/subscription: the active one or data: null. */
  async getActive(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await subscriptionsService.getActive(getParentId(req)));
    } catch (err) {
      next(err);
    }
  },
};
