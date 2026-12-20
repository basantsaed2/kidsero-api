import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createAbonehSubscriptionSchema,
  parentAbonehSubscriptionQuerySchema,
} from "../../../modules/aboneh/aboneh-subscriptions.schema";
import { parentAbonehController as c } from "../controllers/aboneh.controller";

/** Contract v1.7 — mounted at /aboneh-subscriptions. */
const router = Router();

router.get("/", validate({ query: parentAbonehSubscriptionQuerySchema }), c.listSubscriptions);
router.post("/", validate({ body: createAbonehSubscriptionSchema }), c.subscribe);

export default router;
