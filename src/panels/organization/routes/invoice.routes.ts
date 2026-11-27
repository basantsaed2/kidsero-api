import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { invoiceDateRangeQuerySchema } from "../../../modules/invoices/invoices.schema";
import { organizationInvoiceController } from "../controllers/invoice.controller";

const router = Router();

router.get(
  "/",
  can("invoices", "view"),
  validate({ query: invoiceDateRangeQuerySchema }),
  organizationInvoiceController.list
);

export default router;
