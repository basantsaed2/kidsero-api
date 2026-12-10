import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { superadminPlanController } from "../controllers/plan.controller";

const router = Router();

router.get("/", can("plans", "view"), superadminPlanController.subscribers);

export default router;
