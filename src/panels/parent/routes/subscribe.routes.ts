import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { subscribeSchema } from "../../../modules/parent-payments/parent-payments.schema";
import { parentSubscriptionController } from "../controllers/subscription.controller";

/** Contract v1.4 §11.5 — mounted at /subscribe. */
const router = Router();

router.post("/", validate({ body: subscribeSchema }), parentSubscriptionController.subscribe);

export default router;
