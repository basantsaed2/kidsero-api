import { Router } from "express";
import { authenticate } from "../../core/middlewares/auth.middleware";
import { requirePanel } from "../../core/middlewares/panel.middleware";
import { validate } from "../../core/middlewares/validate.middleware";
import { loginRateLimiter } from "../../core/middlewares/rate-limit.middleware";
import { financialLoginSchema } from "../../modules/financial-app/financial-app.schema";
import { financialAuthController } from "./controllers/auth.controller";
import protectedRoutes from "./routes";

/** Financial department app (contract v1.3 Part 8): /api/financial. */
const router = Router();

router.post("/login", loginRateLimiter, validate({ body: financialLoginSchema }), financialAuthController.login);

router.use(authenticate, requirePanel("financial"), protectedRoutes);

export default router;
