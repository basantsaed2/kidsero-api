import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { superadminDashboardQuerySchema } from "../../../modules/dashboard/dashboard.schema";
import { superadminDashboardController } from "../controllers/dashboard.controller";

const router = Router();

router.get(
  "/",
  can("dashboard", "view"),
  validate({ query: superadminDashboardQuerySchema }),
  superadminDashboardController.get
);

export default router;
