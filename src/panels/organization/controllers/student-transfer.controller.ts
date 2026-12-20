import { handler } from "../../../core/utils/handler";
import { sendDeleted, sendSuccess } from "../../../core/utils/response";
import { transfersService } from "../../../modules/transfers/transfers.service";
import { getOrgId } from "./context";

/** Contract v1.3 §6.3: transfer requests TO this organization. */
export const organizationStudentTransferController = {
  list: handler(async (req, res) => {
    const query = (req.validatedQuery ?? req.query) as Record<string, unknown>;
    sendSuccess(res, await transfersService.listForOrganization(getOrgId(req), query));
  }),

  cancel: handler(async (req, res) => {
    await transfersService.cancelByOrganization(getOrgId(req), req.params.id as string);
    sendDeleted(res);
  }),
};
