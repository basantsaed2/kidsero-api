import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { departmentTransactionsQuerySchema } from "../../../modules/financial-app/financial-app.schema";

const router = Router();

router.get("/transactions", validate({ query: departmentTransactionsQuerySchema }), c.transactions);
router.get("/", c.wallet);

export default router;
