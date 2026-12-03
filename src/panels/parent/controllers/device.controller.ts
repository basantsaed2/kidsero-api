import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentDeviceController = {
  async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsService.registerDevice(getParentId(req), req.body));
    } catch (err) {
      next(err);
    }
  },
};
