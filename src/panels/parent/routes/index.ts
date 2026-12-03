import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { parentLogoutSchema } from "../../../modules/parents/parents.schema";
import { parentAuthController } from "../controllers/auth.controller";
import deviceRoutes from "./device.routes";
import childrenRoutes from "./children.routes";
import homeRoutes from "./home.routes";
import notificationRoutes from "./notification.routes";
import profileRoutes from "./profile.routes";

const router = Router();

router.post("/logout", validate({ body: parentLogoutSchema }), parentAuthController.logout);
router.use("/profile", profileRoutes);
router.use("/children", childrenRoutes);
router.use("/home", homeRoutes);
router.use("/notifications", notificationRoutes);
// Extension (not in contract v2): FCM device registration / token refresh.
router.use("/devices", deviceRoutes);

export default router;
