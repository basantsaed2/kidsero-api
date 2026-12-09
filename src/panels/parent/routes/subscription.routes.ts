import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { subscribeSchema } from "../../../modules/parent-payments/parent-payments.schema";
import { parentSubscriptionController } from "../controllers/subscription.controller";

/** Contract v1.3 §9.1 + v1.4 §11.5 — mounted at "/" of the parent router (top-level paths). */
const router = Router();

router.get("/parent-plans", parentSubscriptionController.listPlans);
router.get("/payment-methods", parentSubscriptionController.listPaymentMethods);
router.post("/subscribe", validate({ body: subscribeSchema }), parentSubscriptionController.subscribe);
router.get("/subscription", parentSubscriptionController.getActive);

export default router;
