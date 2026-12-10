import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { assignPlanSchema } from "../../../modules/plans/plans.schema";
import { superadminPlanController } from "../controllers/plan.controller";

const router = Router();

router.get("/", can("subscribers", "view"), superadminPlanController.subscribers);
router.get("/plans", can("subscribers", "view"), superadminPlanController.select);
router.post("/assign-plan", can("subscribers", "update"), validate({ body: assignPlanSchema }), superadminPlanController.assignPlan);

export default router;
