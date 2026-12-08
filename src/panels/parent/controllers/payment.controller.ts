import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { paymentsService } from "../../../modules/payments/payments.service";
import { getParentId } from "./context";

/** Paymob payments (extension, not in contract v1.3). */
export const parentPaymentController = {
  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendCreated(res, await paymentsService.create(getParentId(req), req.body));
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await paymentsService.getOwn(getParentId(req), req.params.id as string));
    } catch (err) {
      next(err);
    }
  },
};
