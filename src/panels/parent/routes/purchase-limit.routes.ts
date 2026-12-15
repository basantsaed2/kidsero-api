import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { requireProPlan } from "../../../core/middlewares/pro-plan.middleware";
import { parentFinanceController as c } from "../controllers/finance.controller";
import { purchaseLimitQuerySchema, setPurchaseLimitSchema } from "../../../modules/purchase-limits/purchase-limits.schema";

const router = Router();

router.use(requireProPlan("financial"));
router.get("/", validate({ query: purchaseLimitQuerySchema }), c.getPurchaseLimit);
router.put("/", validate({ body: setPurchaseLimitSchema }), c.setPurchaseLimit);

export default router;
