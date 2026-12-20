import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { invoicesService } from "../../../modules/invoices/invoices.service";

export const superadminInvoiceController = {
  listByOrg: handler(async (req, res) => {
    const data = await invoicesService.listForOrg(
      req.params.orgId as string,
      (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
    );
    sendSuccess(res, data);
  }),

  generate: handler(async (req, res) => {
    const data = await invoicesService.generateForOrg(
      req.params.orgId as string,
      (req.validatedQuery ?? req.query) as { startDate: string; endDate: string },
      (req.body as { note: string | null }).note
    );
    sendCreated(res, data);
  }),
};
