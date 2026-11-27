import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";

export const organizationAuthController = {
  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await authService.loginOrganization(req.body);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
};
