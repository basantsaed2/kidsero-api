import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentHomeController = {
  async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsService.getHome(getParentId(req)));
    } catch (err) {
      next(err);
    }
  },
};
