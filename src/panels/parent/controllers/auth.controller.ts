import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";
import { parentsService } from "../../../modules/parents/parents.service";
import { ParentLogoutInput } from "../../../modules/parents/parents.schema";

export const parentAuthController = {
  async signup(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await parentsService.signup(req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.loginParent(req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError("Authentication required");
      }
      // Extension: an optional fcmToken removes that device of this parent.
      const body = (req.body ?? {}) as ParentLogoutInput;
      if (body.fcmToken) {
        await parentsService.removeDevice(req.user.id, body.fcmToken);
      }
      const data = await authService.logoutParent(req.user.jti, req.user.exp);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
