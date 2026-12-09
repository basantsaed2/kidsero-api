import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  adminParentPaymentListQuerySchema,
  rejectParentPaymentSchema,
} from "../../../modules/parent-payments/parent-payments.schema";
import { superadminParentPaymentController as c } from "../controllers/parent-payment.controller";

/** Contract v1.4 §11.5 (approve / reject = update, provisional permission names). */
const router = Router();

router.get("/", can("parent_payments", "view"), validate({ query: adminParentPaymentListQuerySchema }), c.list);
router.post("/:id/approve", can("parent_payments", "update"), c.approve);
router.post("/:id/reject", can("parent_payments", "update"), validate({ body: rejectParentPaymentSchema }), c.reject);

export default router;
