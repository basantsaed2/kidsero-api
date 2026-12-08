import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendDeleted, sendSuccess } from "../../../core/utils/response";
import { transfersService } from "../../../modules/transfers/transfers.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) throw new UnauthorizedError("Organization context required");
  return req.user.organizationId;
}

/** Contract v1.3 §6.3: transfer requests TO this organization. */
export const organizationStudentTransferController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = (req.validatedQuery ?? req.query) as Record<string, unknown>;
      sendSuccess(res, await transfersService.listForOrganization(getOrgId(req), query));
    } catch (err) {
      next(err);
    }
  },

  async cancel(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await transfersService.cancelByOrganization(getOrgId(req), req.params.id as string);
      sendDeleted(res);
    } catch (err) {
      next(err);
    }
  },
};
