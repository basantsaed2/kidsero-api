import { Router } from "express";
import { parentSubscriptionController } from "../controllers/subscription.controller";

/** Contract v1.3 §9.1 — mounted at /subscription (the active subscription or null). */
const router = Router();

router.get("/", parentSubscriptionController.getActive);

export default router;
