import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { parentPlansService } from "../../../modules/parent-plans/parent-plans.service";
import { ParentPlanListQuery } from "../../../modules/parent-plans/parent-plans.schema";

export const superadminParentPlanController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await parentPlansService.list((req.validatedQuery ?? req.query) as ParentPlanListQuery));
  }),

  getById: handler(async (req, res) => {
    sendSuccess(res, await parentPlansService.getById(req.params.id as string));
  }),

  create: handler(async (req, res) => {
    sendCreated(res, await parentPlansService.create(req.body));
  }),

  update: handler(async (req, res) => {
    sendSuccess(res, await parentPlansService.update(req.params.id as string, req.body));
  }),

  remove: handler(async (req, res) => {
    sendSuccess(res, await parentPlansService.remove(req.params.id as string));
  }),
};
