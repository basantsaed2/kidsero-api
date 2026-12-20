import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentDeviceController = {
  register: handler(async (req, res) => {
    sendSuccess(res, await parentsService.registerDevice(getParentId(req), req.body));
  }),
};
