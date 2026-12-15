import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { invoicesService } from "../../../modules/invoices/invoices.service";

export const superadminInvoiceController = {
  async listByOrg(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await invoicesService.listForOrg(
        req.params.orgId as string,
        (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async generate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await invoicesService.generateForOrg(
        req.params.orgId as string,
        (req.validatedQuery ?? req.query) as { startDate: string; endDate: string },
        (req.body as { note: string | null }).note
      );
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },
};
