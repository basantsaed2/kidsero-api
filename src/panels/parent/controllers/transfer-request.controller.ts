import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { transfersService } from "../../../modules/transfers/transfers.service";
import { getParentId } from "./context";

/** Contract v1.3 §9.7 (no Pro check). */
export const parentTransferRequestController = {
  async listPending(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await transfersService.listPendingForParent(getParentId(req)));
    } catch (err) {
      next(err);
    }
  },

  async accept(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await transfersService.accept(getParentId(req), req.params.id as string));
    } catch (err) {
      next(err);
    }
  },

  async reject(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await transfersService.reject(getParentId(req), req.params.id as string));
    } catch (err) {
      next(err);
    }
  },
};
