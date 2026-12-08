import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { requireProPlan } from "../../../core/middlewares/pro-plan.middleware";
import { parentFinanceController as c } from "../controllers/finance.controller";
import { parentProductsQuerySchema } from "../../../modules/catalog/parent-catalog.schema";

/** Contract v1.3 §9.3 (financial access required). */
const router = Router();

router.use(requireProPlan("financial"));
router.get("/", c.departments);
router.get("/:id/products", validate({ query: parentProductsQuerySchema }), c.departmentProducts);
router.get("/:id/categories", c.departmentCategories);

export default router;
