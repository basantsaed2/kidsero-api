import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { organizationDashboardQuerySchema } from "../../../modules/dashboard/dashboard.schema";
import { organizationDashboardController } from "../controllers/dashboard.controller";

const router = Router();

router.get(
  "/",
  can("dashboard", "view"),
  validate({ query: organizationDashboardQuerySchema }),
  organizationDashboardController.get
);

export default router;
