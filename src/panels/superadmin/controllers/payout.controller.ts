import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { AdminPayoutListQuery } from "../../../modules/payouts/payouts.schema";
import { payoutsService } from "../../../modules/payouts/payouts.service";

const actor = (req: { user?: { id: string } }) => ({ panel: "superadmin" as const, id: req.user!.id });

/** /api/superadmin/payouts (contract v1.3 §5.4). */
export const superadminPayoutController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await payoutsService.listForAdmin((req.validatedQuery ?? {}) as AdminPayoutListQuery));
  }),
  approve: handler(async (req, res) => {
    sendSuccess(res, await payoutsService.approve(actor(req), req.params.id as string));
  }),
  reject: handler(async (req, res) => {
    sendSuccess(res, await payoutsService.reject(actor(req), req.params.id as string, req.body.reason));
  }),
};
