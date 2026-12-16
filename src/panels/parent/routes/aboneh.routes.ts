import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createAbonehSubscriptionSchema,
  parentAbonehSubscriptionQuerySchema,
} from "../../../modules/aboneh/aboneh-subscriptions.schema";
import { parentAbonehController as c } from "../controllers/aboneh.controller";

const router = Router();

router.get("/aboneh", c.listTrips);
router.get("/aboneh-subscriptions", validate({ query: parentAbonehSubscriptionQuerySchema }), c.listSubscriptions);
router.post("/aboneh-subscriptions", validate({ body: createAbonehSubscriptionSchema }), c.subscribe);

export default router;
