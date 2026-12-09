import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createPlanSchema,
  planListQuerySchema,
  updatePlanSchema,
} from "../../../modules/plans/plans.schema";
import { superadminPlanController } from "../controllers/plan.controller";

const router = Router();

router.get("/", can("plans", "view"), validate({ query: planListQuerySchema }), superadminPlanController.list);
// Contract v1.4 §10: the organization screens' dropdown. Static path BEFORE /:id.
// Decided: the same permission as the plan resource (plans view). A role that manages
// organizations also needs plans view to fill the plan dropdown.
router.get("/select", can("plans", "view"), superadminPlanController.select);
router.get("/:id", can("plans", "view"), superadminPlanController.getById);
router.post("/", can("plans", "create"), validate({ body: createPlanSchema }), superadminPlanController.create);
router.put("/:id", can("plans", "update"), validate({ body: updatePlanSchema }), superadminPlanController.update);
router.delete("/:id", can("plans", "delete"), superadminPlanController.remove);

export default router;
