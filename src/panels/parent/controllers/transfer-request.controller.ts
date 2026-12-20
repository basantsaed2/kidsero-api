import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { transfersService } from "../../../modules/transfers/transfers.service";
import { getParentId } from "./context";

/** Contract v1.3 §9.7 (no Pro check). */
export const parentTransferRequestController = {
  listPending: handler(async (req, res) => {
    sendSuccess(res, await transfersService.listPendingForParent(getParentId(req)));
  }),

  accept: handler(async (req, res) => {
    sendSuccess(res, await transfersService.accept(getParentId(req), req.params.id as string));
  }),

  reject: handler(async (req, res) => {
    sendSuccess(res, await transfersService.reject(getParentId(req), req.params.id as string));
  }),
};
