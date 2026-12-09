import { randomBytes } from "node:crypto";

/**
 * Payment configuration decisions (contract v1.4). Pure functions so the
 * startup guards can be tested without exiting the process.
 *
 * Every gateway setting (secret key, public key, integration id, HMAC,
 * callback URL, API key, redirection URL) lives on the payment method in the
 * database, secrets encrypted. The only payment variable in the environment is
 * PAYMENT_SECRETS_KEY, the key that encrypts them. Values are never logged.
 */

/**
 * How a wallet charge's paymentReference is verified (§9.2 still sends one).
 * - "verified": only a payment made paid by a verified gateway callback counts.
 * - "trusting": development and tests only; never in production.
 */
export type PaymentMode = "verified" | "trusting";

export function decidePaymentMode(nodeEnv: "development" | "production" | "test"): PaymentMode {
  return nodeEnv === "production" ? "verified" : "trusting";
}

export interface SecretsKeyDecision {
  /** 32-byte AES-256-GCM key, or null when secrets cannot be written (development without a key). */
  key: Buffer | null;
  /** Set when the server must refuse to start. */
  error?: string;
  warning?: string;
}

/**
 * PAYMENT_SECRETS_KEY: 32 bytes, base64. Production refuses to start without a
 * valid key. A present but invalid key is refused everywhere. Development
 * without a key starts (warning) but cannot save gateway secrets (503). Tests
 * without a key get a random per-process key.
 */
export function decidePaymentSecretsKey(nodeEnv: "development" | "production" | "test", raw: string): SecretsKeyDecision {
  const value = raw.trim();
  if (value) {
    const buf = /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? Buffer.from(value, "base64") : Buffer.alloc(0);
    if (buf.length !== 32) {
      return { key: null, error: "PAYMENT_SECRETS_KEY must be 32 bytes encoded in base64 (e.g. `openssl rand -base64 32`)." };
    }
    return { key: buf };
  }
  if (nodeEnv === "production") {
    return { key: null, error: "PAYMENT_SECRETS_KEY is required in production (32 bytes, base64)." };
  }
  if (nodeEnv === "test") return { key: randomBytes(32) };
  return {
    key: null,
    warning: "[payments] PAYMENT_SECRETS_KEY is not set: gateway secrets of payment methods cannot be saved (development).",
  };
}
