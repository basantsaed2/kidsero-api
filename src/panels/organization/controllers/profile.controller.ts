import { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { organizationsService } from "../../../modules/organizations/organizations.service";
import {
  isOrganizationOwner,
  orgAccountService,
  OWNER_ONLY_MESSAGE,
} from "../../../modules/org-account/org-account.service";
import { orgCaller } from "./account.controller";
import { getOrgId } from "./context";

export const organizationProfileController = {
  get: handler(async (req, res) => {
    sendSuccess(res, await organizationsService.getById(getOrgId(req)));
  }),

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
  update: handler(async (req, res) => {
    sendSuccess(res, await orgAccountService.updateProfile(orgCaller(req), req.body));
  }),
};
