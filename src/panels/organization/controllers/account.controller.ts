import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { OrgCaller, orgAccountService } from "../../../modules/org-account/org-account.service";

/** The caller from the token only (never from the body). */
export function orgCaller(req: Request): OrgCaller {
  if (!req.user?.organizationId) throw new UnauthorizedError("Organization context required");
  return { id: req.user.id, organizationId: req.user.organizationId };
}

/** GET|PUT /api/organization/account (extension): the logged-in user's own account. */
export const organizationAccountController = {
  get: handler(async (req, res) => {
    sendSuccess(res, await orgAccountService.getAccount(orgCaller(req)));
  }),

  update: handler(async (req, res) => {
    sendSuccess(res, await orgAccountService.updateAccount(orgCaller(req), req.body));
  }),
};
