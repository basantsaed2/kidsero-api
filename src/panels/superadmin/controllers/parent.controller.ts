import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { parentsAdminService } from "../../../modules/parents/parents-admin.service";
import { AdminParentListQuery } from "../../../modules/parents/parents.schema";

export const superadminParentController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await parentsAdminService.list((req.validatedQuery ?? req.query) as AdminParentListQuery));
  }),
};
