import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { parentPlansService } from "../../../modules/parent-plans/parent-plans.service";
import { subscriptionsService } from "../../../modules/subscriptions/subscriptions.service";
import { parentPaymentsService } from "../../../modules/parent-payments/parent-payments.service";
import { paymentMethodsService } from "../../../modules/payment-methods/payment-methods.service";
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

  /** GET /api/parents/payment-methods (v1.4 §11.5): active methods, no pagination, no secrets. */
  async listPaymentMethods(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await paymentMethodsService.listForParents());
    } catch (err) {
      next(err);
    }
  },

  /** POST /api/parents/subscribe (v1.4 §11.5). */
  async subscribe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendCreated(res, await parentPaymentsService.subscribe(getParentId(req), req.body));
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
