import { Router } from "express";
import { parentSubscriptionController } from "../controllers/subscription.controller";

/** Contract v1.4 §11.5 — mounted at /payment-methods (active methods, no secrets). */
const router = Router();

router.get("/", parentSubscriptionController.listPaymentMethods);

export default router;
