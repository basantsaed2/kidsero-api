import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { requireProPlan } from "../../../core/middlewares/pro-plan.middleware";
import { parentFinanceController as c } from "../controllers/finance.controller";
import { idempotent } from "../../../core/middlewares/idempotency.middleware";
import { walletChargeSchema, walletQuerySchema, walletTransactionsQuerySchema } from "../../../modules/wallets/wallets.schema";

/** Contract v1.3 §9.2 (financial access required). */
const router = Router();

router.use(requireProPlan("financial"));
router.get("/transactions", validate({ query: walletTransactionsQuerySchema }), c.walletTransactions);
router.post("/charge", validate({ body: walletChargeSchema }), idempotent({ required: false }), c.charge);
router.get("/", validate({ query: walletQuerySchema }), c.getWallet);

export default router;
