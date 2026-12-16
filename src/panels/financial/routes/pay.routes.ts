import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { idempotent } from "../../../core/middlewares/idempotency.middleware";
import { braceletSchema, paySchema } from "../../../modules/purchases/purchases.schema";

const router = Router();

// The cashier scans, compares the photo, then confirms (POST /) or rejects.
router.post("/scan", validate({ body: braceletSchema }), c.scanBracelet);
router.post("/reject", validate({ body: braceletSchema }), c.rejectBracelet);

// Decision 6: Idempotency-Key is required on POST /pay. Body validation runs first (400).
router.post("/", validate({ body: paySchema }), idempotent({ required: true }), c.pay);

export default router;
