import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  rejectSubscriptionRequestSchema,
  subscriptionRequestListQuerySchema,
} from "../../../modules/aboneh/aboneh-subscriptions.schema";
import { organizationAbonehController as c } from "../controllers/aboneh.controller";

const router = Router();

router.get("/", can("subscription_requests", "view"), validate({ query: subscriptionRequestListQuerySchema }), c.listRequests);
router.post("/:id/accept", can("subscription_requests", "update"), c.acceptRequest);
router.post("/:id/reject", can("subscription_requests", "update"), validate({ body: rejectSubscriptionRequestSchema }), c.rejectRequest);

export default router;
