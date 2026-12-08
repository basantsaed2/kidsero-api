import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { requiredDateRangeQuerySchema } from "../../../modules/financial-app/financial-app.schema";

const router = Router();

router.get("/", validate({ query: requiredDateRangeQuerySchema }), c.dashboard);

export default router;
