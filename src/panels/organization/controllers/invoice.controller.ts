import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendSuccess } from "../../../core/utils/response";
import { invoicesService } from "../../../modules/invoices/invoices.service";

export const organizationInvoiceController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user?.organizationId) {
        throw new UnauthorizedError("Organization context required");
      }
      const data = await invoicesService.listForOrg(
        req.user.organizationId,
        (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
