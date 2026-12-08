import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { env } from "./config/env";
import { errorHandler } from "./core/middlewares/error.middleware";
import { NotFoundError } from "./core/errors/app-error";
import superadminRoutes from "./panels/superadmin/superadmin.routes";
import organizationRoutes from "./panels/organization/organization.routes";
import driverRoutes from "./panels/driver/driver.routes";
import parentRoutes from "./panels/parent/parent.routes";
import financialRoutes from "./panels/financial/financial.routes";
import paymentWebhookRoutes from "./webhooks/payments.routes";

const app = express();

if (env.TRUST_PROXY) {
  const hops = Number(env.TRUST_PROXY);
  app.set("trust proxy", Number.isFinite(hops) ? hops : env.TRUST_PROXY === "true" ? 1 : env.TRUST_PROXY);
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

app.use(
  cors({
    origin: env.corsOrigins.length === 0 ? true : env.corsOrigins,
  })
);

// Payment-provider callbacks: own small body limit and rate limit, no auth
// (HMAC-signed), mounted before the general JSON parser and /api limiter.
app.use("/api/payments", paymentWebhookRoutes);

app.use(express.json({ limit: "25mb" }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later", errors: [] },
});

app.use("/api", apiLimiter);

// Public static serving for uploaded files (contract section 0.6)
app.use(
  "/uploads",
  express.static(path.resolve(process.cwd(), "uploads"), {
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", "inline");
    },
  })
);

app.get("/health", (_req, res) => {
  res.json({ message: "success", data: {} });
});

app.use("/api/superadmin", superadminRoutes);
app.use("/api/organization", organizationRoutes);
app.use("/api/drivers", driverRoutes);
app.use("/api/parents", parentRoutes);
app.use("/api/financial", financialRoutes);

app.use((_req, _res, next) => {
  next(new NotFoundError("Endpoint not found"));
});

app.use(errorHandler);

export default app;
