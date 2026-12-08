import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createParentPlanSchema,
  parentPlanListQuerySchema,
  updateParentPlanSchema,
} from "../../../modules/parent-plans/parent-plans.schema";
import { superadminParentPlanController } from "../controllers/parent-plan.controller";

const router = Router();

router.get("/", can("parent_plans", "view"), validate({ query: parentPlanListQuerySchema }), superadminParentPlanController.list);
router.get("/:id", can("parent_plans", "view"), superadminParentPlanController.getById);
router.post("/", can("parent_plans", "create"), validate({ body: createParentPlanSchema }), superadminParentPlanController.create);
router.put("/:id", can("parent_plans", "update"), validate({ body: updateParentPlanSchema }), superadminParentPlanController.update);
router.delete("/:id", can("parent_plans", "delete"), superadminParentPlanController.remove);

export default router;
