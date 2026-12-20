import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { plansService } from "../../../modules/plans/plans.service";

export const superadminPlanController = {
  list: handler(async (req, res) => {
    const data = await plansService.list(req.query);
    sendSuccess(res, data);
  }),

  select: handler(async (_req, res) => {
    sendSuccess(res, await plansService.listForSelect());
  }),

  subscribers: handler(async (_req, res) => {
    sendSuccess(res, await plansService.listSubscribers());
  }),

  assignPlan: handler(async (req, res) => {
    sendSuccess(res, await plansService.assignPlan(req.body));
  }),

  getById: handler(async (req, res) => {
    const data = await plansService.getById(req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await plansService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await plansService.update(req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await plansService.remove(req.params.id as string);
    sendSuccess(res, data);
  }),
};
