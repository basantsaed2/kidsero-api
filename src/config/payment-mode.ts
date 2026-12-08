/**
 * Decides how payments are verified (Paymob extension, not in contract v1.3).
 * Pure function so the startup guard can be tested without exiting the process.
 *
 * - "paymob": Paymob is fully configured and enabled. Only a verified Paymob
 *   callback can make a payment paid.
 * - "trusting": development only. POST /subscribe trusts the paymentReference.
 *   Allowed when NODE_ENV is not production, or in production only with an
 *   explicit ALLOW_UNVERIFIED_PAYMENTS=true (loud warning).
 */

export interface PaymobSettings {
  baseUrl: string;
  checkoutUrl: string;
  secretKey: string;
  publicKey: string;
  apiKey: string;
  hmacSecret: string;
  integrationIds: number[];
  notificationUrl: string;
  redirectionUrl: string;
}

export type PaymentMode = "paymob" | "trusting";

export interface PaymentModeDecision {
  mode: PaymentMode | null;
  /** Set when the server must refuse to start. */
  error?: string;
  warning?: string;
  /** Names of the missing Paymob settings (never their values). */
  missing: string[];
}

const REQUIRED: Array<[keyof PaymobSettings, string]> = [
  ["secretKey", "PAYMOB_SECRET_KEY"],
  ["publicKey", "PAYMOB_PUBLIC_KEY"],
  ["apiKey", "PAYMOB_API_KEY"],
  ["hmacSecret", "PAYMOB_HMAC_SECRET"],
  ["notificationUrl", "PAYMOB_NOTIFICATION_URL"],
  ["redirectionUrl", "PAYMOB_REDIRECTION_URL"],
];

export function missingPaymobSettings(s: PaymobSettings): string[] {
  const missing = REQUIRED.filter(([k]) => !String(s[k] ?? "").trim()).map(([, name]) => name);
  if (s.integrationIds.length === 0) missing.push("PAYMOB_INTEGRATION_IDS");
  return missing;
}

export function decidePaymentMode(input: {
  nodeEnv: "development" | "production" | "test";
  /** PAYMOB_ENABLED: true, false, or undefined (auto = enabled when configured). */
  paymobEnabled: boolean | undefined;
  paymob: PaymobSettings;
  allowUnverified: boolean;
}): PaymentModeDecision {
  const missing = missingPaymobSettings(input.paymob);
  const configured = missing.length === 0;

  if (input.paymobEnabled === true && !configured) {
    return {
      mode: null,
      missing,
      error: `PAYMOB_ENABLED=true but Paymob is not fully configured (missing: ${missing.join(", ")}).`,
    };
  }

  const usePaymob = input.paymobEnabled !== false && configured;
  if (usePaymob) return { mode: "paymob", missing };

  if (input.nodeEnv !== "production") {
    return {
      mode: "trusting",
      missing,
      warning:
        "[payments] Paymob is not configured: using the TRUSTING payment verifier (development only). " +
        "POST /api/parents/subscribe accepts any unused paymentReference.",
    };
  }

  if (input.allowUnverified) {
    return {
      mode: "trusting",
      missing,
      warning:
        "!!! [payments] PRODUCTION IS RUNNING WITH UNVERIFIED PAYMENTS (ALLOW_UNVERIFIED_PAYMENTS=true). " +
        "Subscriptions are granted without any payment check. Configure Paymob and remove this flag. !!!",
    };
  }

  return {
    mode: null,
    missing,
    error:
      "Paymob is not configured in production" +
      (missing.length ? ` (missing: ${missing.join(", ")})` : " (PAYMOB_ENABLED=false)") +
      ". Configure Paymob, or set ALLOW_UNVERIFIED_PAYMENTS=true explicitly to run without payment verification.",
  };
}
