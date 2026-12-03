import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentProfileController = {
  async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsService.getProfile(getParentId(req)));
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsService.updateProfile(getParentId(req), req.body));
    } catch (err) {
      next(err);
    }
  },
};
