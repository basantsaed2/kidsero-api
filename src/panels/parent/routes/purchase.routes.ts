import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { requireProPlan } from "../../../core/middlewares/pro-plan.middleware";
import { parentFinanceController as c } from "../controllers/finance.controller";
import { parentPurchasesQuerySchema } from "../../../modules/purchases/purchases.schema";

/** Contract v1.3 §9.5 (financial access required). */
const router = Router();

router.use(requireProPlan("financial"));
router.get("/", validate({ query: parentPurchasesQuerySchema }), c.purchases);

export default router;
