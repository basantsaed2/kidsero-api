import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { paymentsService } from "../../../modules/payments/payments.service";
import { getParentId } from "./context";

/** Paymob payments (extension, not in contract v1.3). */
export const parentPaymentController = {
  create: handler(async (req, res) => {
    sendCreated(res, await paymentsService.create(getParentId(req), req.body));
  }),

  getById: handler(async (req, res) => {
    sendSuccess(res, await paymentsService.getOwn(getParentId(req), req.params.id as string));
  }),
};
