import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { authService } from "../../../modules/auth/auth.service";

export const driverAuthController = {
  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await authService.loginDriver(req.body);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError("Authentication required");
      }
      const result = await authService.logoutDriver(req.user.jti, req.user.exp);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
};
