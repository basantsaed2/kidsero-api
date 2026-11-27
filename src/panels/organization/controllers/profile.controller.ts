import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendSuccess } from "../../../core/utils/response";
import { organizationsService } from "../../../modules/organizations/organizations.service";

export const organizationProfileController = {
  async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user?.organizationId) {
        throw new UnauthorizedError("Organization context required");
      }
      const data = await organizationsService.getById(req.user.organizationId);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
