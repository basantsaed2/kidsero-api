import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { parentsAdminService } from "../../../modules/parents/parents-admin.service";
import { AdminParentListQuery } from "../../../modules/parents/parents.schema";

export const superadminParentController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await parentsAdminService.list((req.validatedQuery ?? req.query) as AdminParentListQuery));
    } catch (err) {
      next(err);
    }
  },
};
