import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { parentPlansService } from "../../../modules/parent-plans/parent-plans.service";
import { subscriptionsService } from "../../../modules/subscriptions/subscriptions.service";
import { parentPaymentsService } from "../../../modules/parent-payments/parent-payments.service";
import { paymentMethodsService } from "../../../modules/payment-methods/payment-methods.service";
import { getParentId } from "./context";

export const parentSubscriptionController = {
  /** GET /api/parents/parent-plans: active plans, no pro check. */
  listPlans: handler(async (_req, res) => {
    sendSuccess(res, await parentPlansService.listActiveForParent());
  }),

  /** GET /api/parents/payment-methods (v1.4 §11.5): active methods, no pagination, no secrets. */
  listPaymentMethods: handler(async (_req, res) => {
    sendSuccess(res, await paymentMethodsService.listForParents());
  }),

  /** POST /api/parents/subscribe (v1.4 §11.5). */
  subscribe: handler(async (req, res) => {
    sendCreated(res, await parentPaymentsService.subscribe(getParentId(req), req.body));
  }),

  /** GET /api/parents/subscription: the active one or data: null. */
  getActive: handler(async (req, res) => {
    sendSuccess(res, await subscriptionsService.getActive(getParentId(req)));
  }),
};
