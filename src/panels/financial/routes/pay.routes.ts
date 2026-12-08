import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { idempotent } from "../../../core/middlewares/idempotency.middleware";
import { paySchema } from "../../../modules/purchases/purchases.schema";

const router = Router();

// Decision 6: Idempotency-Key is required on POST /pay. Body validation runs first (400).
router.post("/", validate({ body: paySchema }), idempotent({ required: true }), c.pay);

export default router;
