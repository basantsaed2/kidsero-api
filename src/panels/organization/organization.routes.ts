import { Router } from "express";
import { authenticate } from "../../core/middlewares/auth.middleware";
import { requirePanel } from "../../core/middlewares/panel.middleware";
import { validate } from "../../core/middlewares/validate.middleware";
import { loginRateLimiter } from "../../core/middlewares/rate-limit.middleware";
import { emailLoginSchema } from "../../modules/auth/auth.schema";
import { organizationAuthController } from "./controllers/auth.controller";
import protectedRoutes from "./routes";

const router = Router();

router.post(
  "/login",
  loginRateLimiter,
  validate({ body: emailLoginSchema }),
  organizationAuthController.login
);

router.use(authenticate, requirePanel("organization"), protectedRoutes);

export default router;
