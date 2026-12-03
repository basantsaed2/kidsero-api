import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentChildrenController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsService.listChildren(getParentId(req)));
    } catch (err) {
      next(err);
    }
  },

  async add(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsService.addChildren(getParentId(req), req.body));
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const studentId = req.params.studentId as string;
      sendSuccess(res, await parentsService.removeChild(getParentId(req), studentId));
    } catch (err) {
      next(err);
    }
  },
};
