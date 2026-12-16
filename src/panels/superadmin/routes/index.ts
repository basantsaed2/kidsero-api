import { Router } from "express";
import roleRoutes from "./role.routes";
import adminRoutes from "./admin.routes";
import dashboardRoutes from "./dashboard.routes";
import countryRoutes from "./country.routes";
import cityRoutes from "./city.routes";
import orgTypeRoutes from "./org-type.routes";
import invoiceRoutes from "./invoice.routes";
import organizationRoutes from "./organization.routes";
import vehicleTypeRoutes from "./vehicle-type.routes";
import planRoutes from "./plan.routes";
import subscriberRoutes from "./subscriber.routes";
import settingsRoutes from "./settings.routes";
import zoneRoutes from "./zone.routes";
import parentRoutes from "./parent.routes";
import studentRoutes from "./student.routes";
import parentPlanRoutes from "./parent-plan.routes";
import payoutRoutes from "./payout.routes";
import paymentMethodRoutes from "./payment-method.routes";
import parentPaymentRoutes from "./parent-payment.routes";
import abonehRoutes from "./aboneh.routes";

const router = Router();

router.use("/dashboard", dashboardRoutes);
router.use("/role", roleRoutes);
router.use("/admin", adminRoutes);
router.use("/country", countryRoutes);
router.use("/city", cityRoutes);
router.use("/organization/type", orgTypeRoutes);
router.use("/organization", invoiceRoutes); // /organization/invoice/:orgId & /organization/generate-invoice/:orgId BEFORE /:id
router.use("/organization", organizationRoutes);
router.use("/aboneh", abonehRoutes);
router.use("/vehicle/type", vehicleTypeRoutes);
router.use("/plan", planRoutes);
router.use("/subscribers", subscriberRoutes);
router.use("/settings", settingsRoutes);
router.use("/zones", zoneRoutes);
router.use("/parents", parentRoutes);
router.use("/students", studentRoutes);
router.use("/parent-plans", parentPlanRoutes);
router.use("/payouts", payoutRoutes);
router.use("/payment-methods", paymentMethodRoutes);
router.use("/parent-payments", parentPaymentRoutes);

export default router;
