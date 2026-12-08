import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { idempotent } from "../../../core/middlewares/idempotency.middleware";
import {
  createFinancialDepartmentSchema,
  financialDepartmentListQuerySchema,
  updateFinancialDepartmentSchema,
} from "../../../modules/financial-departments/financial-departments.schema";
import { payoutListQuerySchema, payoutRequestSchema } from "../../../modules/payouts/payouts.schema";
import { organizationFinancialDepartmentController as c } from "../controllers/financial-department.controller";

const router = Router();

router.get("/", can("financial_departments", "view"), validate({ query: financialDepartmentListQuerySchema }), c.list);
router.get("/:id/payouts", can("payouts", "view"), validate({ query: payoutListQuerySchema }), c.listPayouts);
router.post(
  "/:id/payouts",
  can("payouts", "create"),
  validate({ body: payoutRequestSchema }),
  idempotent({ required: false }),
  c.requestPayout
);
router.get("/:id", can("financial_departments", "view"), c.getById);
router.post("/", can("financial_departments", "create"), validate({ body: createFinancialDepartmentSchema }), c.create);
router.put("/:id", can("financial_departments", "update"), validate({ body: updateFinancialDepartmentSchema }), c.update);
router.delete("/:id", can("financial_departments", "delete"), c.remove);

export default router;
