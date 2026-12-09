import { handler } from "../../../core/utils/handler";
import { sendCreated, sendDeleted, sendSuccess } from "../../../core/utils/response";
import { PaymentMethodListQuery } from "../../../modules/payment-methods/payment-methods.schema";
import { paymentMethodsService } from "../../../modules/payment-methods/payment-methods.service";

/** /api/superadmin/payment-methods (contract v1.4 §11.4). */
export const superadminPaymentMethodController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await paymentMethodsService.list((req.validatedQuery ?? {}) as PaymentMethodListQuery));
  }),
  getById: handler(async (req, res) => {
    sendSuccess(res, await paymentMethodsService.getById(req.params.id as string));
  }),
  create: handler(async (req, res) => {
    sendCreated(res, await paymentMethodsService.create(req.body));
  }),
  update: handler(async (req, res) => {
    sendSuccess(res, await paymentMethodsService.update(req.params.id as string, req.body));
  }),
  remove: handler(async (req, res) => {
    await paymentMethodsService.remove(req.params.id as string);
    sendDeleted(res);
  }),
};
