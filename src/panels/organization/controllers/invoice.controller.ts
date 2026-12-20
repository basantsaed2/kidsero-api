import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { invoicesService } from "../../../modules/invoices/invoices.service";

export const organizationInvoiceController = {
  list: handler(async (req, res) => {
    if (!req.user?.organizationId) {
      throw new UnauthorizedError("Organization context required");
    }
    const data = await invoicesService.listForOrg(
      req.user.organizationId,
      (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
    );
    sendSuccess(res, data);
  }),
};
