import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { AdminParentPaymentListQuery } from "../../../modules/parent-payments/parent-payments.schema";
import { parentPaymentsService } from "../../../modules/parent-payments/parent-payments.service";

/** /api/superadmin/parent-payments (contract v1.4 §11.5). */
export const superadminParentPaymentController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await parentPaymentsService.listForAdmin((req.validatedQuery ?? {}) as AdminParentPaymentListQuery));
  }),
  approve: handler(async (req, res) => {
    sendSuccess(res, await parentPaymentsService.approve(req.user!.id, req.params.id as string));
  }),
  reject: handler(async (req, res) => {
    sendSuccess(res, await parentPaymentsService.reject(req.user!.id, req.params.id as string, req.body.reason));
  }),
};
