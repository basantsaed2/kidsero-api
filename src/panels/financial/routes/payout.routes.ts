import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { idempotent } from "../../../core/middlewares/idempotency.middleware";
import { payoutListQuerySchema, payoutRequestSchema } from "../../../modules/payouts/payouts.schema";

const router = Router();

router.get("/", validate({ query: payoutListQuerySchema }), c.listPayouts);
router.post("/", validate({ body: payoutRequestSchema }), idempotent({ required: false }), c.requestPayout);

export default router;
