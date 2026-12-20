import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { parentsService } from "../../../modules/parents/parents.service";
import { getParentId } from "./context";

export const parentChildrenController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await parentsService.listChildren(getParentId(req)));
  }),

  add: handler(async (req, res) => {
    sendSuccess(res, await parentsService.addChildren(getParentId(req), req.body));
  }),

  remove: handler(async (req, res) => {
    const studentId = req.params.studentId as string;
    sendSuccess(res, await parentsService.removeChild(getParentId(req), studentId));
  }),
};
