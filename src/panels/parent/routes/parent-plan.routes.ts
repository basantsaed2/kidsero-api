import { Router } from "express";
import { parentSubscriptionController } from "../controllers/subscription.controller";

/** Contract v1.3 §9.1 — mounted at /parent-plans (active plans only). */
const router = Router();

router.get("/", parentSubscriptionController.listPlans);

export default router;
