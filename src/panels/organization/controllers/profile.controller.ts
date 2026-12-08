import { NextFunction, Request, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "../../../core/errors/app-error";
import { sendSuccess } from "../../../core/utils/response";
import { organizationsService } from "../../../modules/organizations/organizations.service";
import {
  isOrganizationOwner,
  orgAccountService,
  OWNER_ONLY_MESSAGE,
} from "../../../modules/org-account/org-account.service";
import { orgCaller } from "./account.controller";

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

  /** Before validation: a sub-admin gets 403 whatever the body is. */
  ownerOnly(req: Request, _res: Response, next: NextFunction): void {
    try {
      if (!isOrganizationOwner(orgCaller(req))) throw new ForbiddenError(OWNER_ONLY_MESSAGE);
      next();
    } catch (err) {
      next(err);
    }
  },

  /** PUT /api/organization/profile (extension, owner only). */
  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await orgAccountService.updateProfile(orgCaller(req), req.body));
    } catch (err) {
      next(err);
    }
  },
};
