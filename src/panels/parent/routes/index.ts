import { Router } from "express";
import { parentAuthController } from "../controllers/auth.controller";
import childrenRoutes from "./children.routes";
import homeRoutes from "./home.routes";
import notificationRoutes from "./notification.routes";
import profileRoutes from "./profile.routes";

const router = Router();

router.post("/logout", parentAuthController.logout);
router.use("/profile", profileRoutes);
router.use("/children", childrenRoutes);
router.use("/home", homeRoutes);
router.use("/notifications", notificationRoutes);

export default router;
