import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { parentLogoutSchema } from "../../../modules/parents/parents.schema";
import { parentAuthController } from "../controllers/auth.controller";
import deviceRoutes from "./device.routes";
import childrenRoutes from "./children.routes";
import homeRoutes from "./home.routes";
import notificationRoutes from "./notification.routes";
import profileRoutes from "./profile.routes";
import subscriptionRoutes from "./subscription.routes";
import paymentRoutes from "./payment.routes";
import attendanceRoutes from "./attendance.routes";
import transferRequestRoutes from "./transfer-request.routes";
import walletRoutes from "./wallet.routes";
import departmentRoutes from "./department.routes";
import blockRoutes from "./block.routes";
import purchaseRoutes from "./purchase.routes";

const router = Router();

router.post("/logout", validate({ body: parentLogoutSchema }), parentAuthController.logout);
router.use("/profile", profileRoutes);
router.use("/children", childrenRoutes);
router.use("/home", homeRoutes);
router.use("/notifications", notificationRoutes);
router.use("/devices", deviceRoutes);
// Contract v1.3 §9.1: /parent-plans, /subscribe, /subscription
router.use("/", subscriptionRoutes);
// Paymob payments (extension, not in contract v1.3)
router.use("/payments", paymentRoutes);
// Contract v1.3 §9.6 / §9.7 (no Pro check)
router.use("/attendance", attendanceRoutes);
router.use("/transfer-requests", transferRequestRoutes);
// Contract v1.3 §9.2 – §9.5 (each router applies requireProPlan("financial"))
router.use("/wallet", walletRoutes);
router.use("/departments", departmentRoutes);
router.use("/blocks", blockRoutes);
router.use("/purchases", purchaseRoutes);

export default router;
