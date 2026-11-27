import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  generateInvoiceQuerySchema,
  invoiceDateRangeQuerySchema,
} from "../../../modules/invoices/invoices.schema";
import { superadminInvoiceController } from "../controllers/invoice.controller";

const router = Router();

router.get(
  "/invoice/:orgId",
  can("invoices", "view"),
  validate({ query: invoiceDateRangeQuerySchema }),
  superadminInvoiceController.listByOrg
);

router.post(
  "/generate-invoice/:orgId",
  can("invoices", "create"),
  validate({ query: generateInvoiceQuerySchema }),
  superadminInvoiceController.generate
);

export default router;
