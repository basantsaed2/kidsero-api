import "dotenv/config";
import { z } from "zod";
import { decidePaymentMode, PaymobSettings } from "./payment-mode";

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(8, "JWT_SECRET must be at least 8 characters"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  BASE_URL: z.string().url("BASE_URL must be a valid URL").default("http://localhost:3000"),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  CORS_ORIGINS: z.string().optional().default(""),
  TRUST_PROXY: z.string().optional().default(""),
  // ── Parent push (FCM, extension not in contract v2) ──
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional().default("secrets/firebase-service-account.json"),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional().default(""),
  /** Unset → enabled only when credentials load. */
  FCM_ENABLED: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()),
  FCM_DRY_RUN: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional().default("false")),
  PUSH_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(30000),
  PUSH_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(3),
  // ── Paymob payments (extension, not in contract v1.3). Never logged. ──
  PAYMOB_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().default("https://accept.paymob.com")),
  /** Unified Checkout page (Egypt region in Paymob's docs). */
  PAYMOB_CHECKOUT_URL: z.preprocess(emptyToUndefined, z.string().url().default("https://eg.checkout.paymob.com/")),
  PAYMOB_SECRET_KEY: z.string().optional().default(""),
  PAYMOB_PUBLIC_KEY: z.string().optional().default(""),
  /** API key: used only to get an auth token for the transaction inquiry API. */
  PAYMOB_API_KEY: z.string().optional().default(""),
  PAYMOB_HMAC_SECRET: z.string().optional().default(""),
  /** Comma-separated integration ids (numbers). */
  PAYMOB_INTEGRATION_IDS: z.string().optional().default(""),
  PAYMOB_NOTIFICATION_URL: z.string().optional().default(""),
  PAYMOB_REDIRECTION_URL: z.string().optional().default(""),
  /** Unset → enabled only when fully configured. */
  PAYMOB_ENABLED: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()),
  ALLOW_UNVERIFIED_PAYMENTS: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional().default("false")),
  // ── Socket.IO (contract v1.3 Phase 4). Only the in-memory adapter (one instance) exists. ──
  SOCKET_ADAPTER: z.preprocess(emptyToUndefined, z.string().trim().default("memory")),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (parsed.data.SOCKET_ADAPTER !== "memory") {
  console.error(
    `SOCKET_ADAPTER="${parsed.data.SOCKET_ADAPTER}" is not implemented yet. Only "memory" (a single server instance) is supported; see docs/SCALING.md for the multi-instance plan.`
  );
  process.exit(1);
}

const corsOrigins = parsed.data.CORS_ORIGINS.split(",")
  .map((o) => o.trim())
  .filter((o) => o.length > 0);

if (parsed.data.NODE_ENV === "production") {
  if (
    parsed.data.JWT_SECRET.length < 32 ||
    parsed.data.JWT_SECRET.toLowerCase().includes("change-me")
  ) {
    console.error(
      "Invalid JWT_SECRET in production: must be at least 32 characters and not a placeholder."
    );
    process.exit(1);
  }

  if (corsOrigins.length === 0) {
    console.error("CORS_ORIGINS is required in production.");
    process.exit(1);
  }
}

const integrationIdParts = parsed.data.PAYMOB_INTEGRATION_IDS.split(",")
  .map((s) => s.trim())
  .filter((s) => s.length > 0);
const paymobIntegrationIds = integrationIdParts.map((s) => Number(s));
if (paymobIntegrationIds.some((n) => !Number.isSafeInteger(n) || n <= 0)) {
  console.error("PAYMOB_INTEGRATION_IDS must be a comma-separated list of positive integers.");
  process.exit(1);
}

const paymob: PaymobSettings = {
  baseUrl: parsed.data.PAYMOB_BASE_URL.replace(/\/+$/, ""),
  checkoutUrl: parsed.data.PAYMOB_CHECKOUT_URL,
  secretKey: parsed.data.PAYMOB_SECRET_KEY.trim(),
  publicKey: parsed.data.PAYMOB_PUBLIC_KEY.trim(),
  apiKey: parsed.data.PAYMOB_API_KEY.trim(),
  hmacSecret: parsed.data.PAYMOB_HMAC_SECRET.trim(),
  integrationIds: paymobIntegrationIds,
  notificationUrl: parsed.data.PAYMOB_NOTIFICATION_URL.trim(),
  redirectionUrl: parsed.data.PAYMOB_REDIRECTION_URL.trim(),
};

const paymentDecision = decidePaymentMode({
  nodeEnv: parsed.data.NODE_ENV,
  paymobEnabled: parsed.data.PAYMOB_ENABLED === undefined ? undefined : parsed.data.PAYMOB_ENABLED === "true",
  paymob,
  allowUnverified: parsed.data.ALLOW_UNVERIFIED_PAYMENTS === "true",
});
if (paymentDecision.error || !paymentDecision.mode) {
  console.error(`Payment configuration refused: ${paymentDecision.error ?? "unknown"}`);
  process.exit(1);
}
if (paymentDecision.warning && parsed.data.NODE_ENV !== "test") {
  console.warn(paymentDecision.warning);
}

export const env = {
  ...parsed.data,
  BASE_URL: parsed.data.BASE_URL.replace(/\/+$/, ""),
  corsOrigins,
  fcmEnabledSetting:
    parsed.data.FCM_ENABLED === undefined ? ("auto" as const) : parsed.data.FCM_ENABLED === "true",
  fcmDryRun: parsed.data.FCM_DRY_RUN === "true",
  paymob,
  paymentMode: paymentDecision.mode,
};
