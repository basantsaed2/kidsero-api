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
import purchaseLimitRoutes from "./purchase-limit.routes";
import abonehRoutes from "./aboneh.routes";
import rideOfferRoutes from "./ride-offer.routes";
import schoolBusRequestRoutes from "./school-bus-request.routes";

const router = Router();

router.post("/logout", validate({ body: parentLogoutSchema }), parentAuthController.logout);
router.use("/profile", profileRoutes);
router.use("/children", childrenRoutes);
router.use("/home", homeRoutes);
router.use("/notifications", notificationRoutes);
router.use("/devices", deviceRoutes);
router.use("/", subscriptionRoutes);
router.use("/payments", paymentRoutes);
router.use("/attendance", attendanceRoutes);
router.use("/transfer-requests", transferRequestRoutes);
router.use("/wallet", walletRoutes);
router.use("/departments", departmentRoutes);
router.use("/blocks", blockRoutes);
router.use("/purchases", purchaseRoutes);
router.use("/purchase-limits", purchaseLimitRoutes);
router.use("/ride-offers", rideOfferRoutes);
router.use("/school-bus-requests", schoolBusRequestRoutes);
router.use("/", abonehRoutes); // /aboneh and /aboneh-subscriptions

export default router;
