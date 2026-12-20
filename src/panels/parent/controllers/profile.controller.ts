import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentProfileController = {
  get: handler(async (req, res) => {
    sendSuccess(res, await parentsService.getProfile(getParentId(req)));
  }),

  update: handler(async (req, res) => {
    sendSuccess(res, await parentsService.updateProfile(getParentId(req), req.body));
  }),
};
