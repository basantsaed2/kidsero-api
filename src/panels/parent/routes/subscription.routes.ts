import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { subscribeSchema } from "../../../modules/subscriptions/subscriptions.schema";
import { parentSubscriptionController } from "../controllers/subscription.controller";

/** Contract v1.3 §9.1 — mounted at "/" of the parent router (three top-level paths). */
const router = Router();

router.get("/parent-plans", parentSubscriptionController.listPlans);
router.post("/subscribe", validate({ body: subscribeSchema }), parentSubscriptionController.subscribe);
router.get("/subscription", parentSubscriptionController.getActive);

export default router;
