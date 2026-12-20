import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentHomeController = {
  get: handler(async (req, res) => {
    const q = (req.validatedQuery ?? req.query) as { date?: string };
    sendSuccess(res, await parentsService.getHome(getParentId(req), q));
  }),
};
