import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentNotificationController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await parentsService.listNotifications(getParentId(req), req.query));
  }),
};
