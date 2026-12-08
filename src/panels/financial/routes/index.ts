import { Router } from "express";
import { financialAuthController } from "../controllers/auth.controller";
import profileRoutes from "./profile.routes";
import dashboardRoutes from "./dashboard.routes";
import categoryRoutes from "./category.routes";
import productRoutes from "./product.routes";
import payRoutes from "./pay.routes";
import walletRoutes from "./wallet.routes";
import payoutRoutes from "./payout.routes";
import reportRoutes from "./report.routes";

const router = Router();

router.post("/logout", financialAuthController.logout);
router.use("/profile", profileRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/categories", categoryRoutes);
router.use("/products", productRoutes);
router.use("/pay", payRoutes);
router.use("/wallet", walletRoutes);
router.use("/payouts", payoutRoutes);
router.use("/reports", reportRoutes);

export default router;
