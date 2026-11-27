import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";

export const superadminAuthController = {
  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await authService.loginSuperAdmin(req.body);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
};
