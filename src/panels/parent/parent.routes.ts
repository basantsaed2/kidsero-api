import { Router } from "express";
import { authenticate } from "../../core/middlewares/auth.middleware";
import { requirePanel } from "../../core/middlewares/panel.middleware";
import { validate } from "../../core/middlewares/validate.middleware";
import { loginRateLimiter } from "../../core/middlewares/rate-limit.middleware";
import { parentLoginSchema, parentSignupSchema } from "../../modules/parents/parents.schema";
import { parentAuthController } from "./controllers/auth.controller";
import protectedRoutes from "./routes";

const router = Router();

router.post("/signup", loginRateLimiter, validate({ body: parentSignupSchema }), parentAuthController.signup);
router.post("/login", loginRateLimiter, validate({ body: parentLoginSchema }), parentAuthController.login);

router.use(authenticate, requirePanel("parent"), protectedRoutes);

export default router;
