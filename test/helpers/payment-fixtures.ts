import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { env } from "../../src/config/env";
import { encryptSecret, setPaymentSecretsKeyForTests } from "../../src/core/utils/secret-box";

import { CreateIntentionInput, PaymobClient, PaymobIntentionCredentials, PaymobTransaction } from "../../src/services/paymob/paymob-client";

// npm test may run with NODE_ENV=development and no PAYMENT_SECRETS_KEY: use a random per-process key.
if (!env.paymentSecretsKey) setPaymentSecretsKeyForTests(randomBytes(32));

/** Rows for FakeMoneyDb.paymentMethods (contract v1.4 §11). Secrets are encrypted like the service does. */
export function manualMethodRow(id = "pm-manual", extra: Record<string, unknown> = {}) {
  const now = new Date("2026-12-01T00:00:00Z");
  return {
    id,
    name: "Bank transfer",
    nameAr: "تحويل بنكي",
    logo: null,
    type: "manual",
    isActive: true,
    isDefault: false,
    defaultSlot: null,
    environment: null,
    secretKeyEncrypted: null,
    hmacEncrypted: null,
    publicKey: null,
    integrationId: null,
    callbackUrl: null,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

export const GATEWAY_SECRET_KEY = "sk_test_gateway_secret_DO_NOT_LEAK";
export const GATEWAY_HMAC = "hmac_gateway_secret_DO_NOT_LEAK";
export const GATEWAY_API_KEY = "api_key_gateway_secret_DO_NOT_LEAK";

/** apiKey: the inquiry API key (pass null for a method without one: the inquiry is skipped). */
export function integrationMethodRow(
  id = "pm-card",
  extra: Record<string, unknown> & { secretKey?: string; hmac?: string; apiKey?: string | null } = {}
) {
  const { secretKey = GATEWAY_SECRET_KEY, hmac = GATEWAY_HMAC, apiKey = GATEWAY_API_KEY, ...rest } = extra;
  const now = new Date("2026-12-02T00:00:00Z");
  return {
    id,
    name: "Card gateway",
    nameAr: "بوابة البطاقات",
    logo: null,
    type: "integration",
    isActive: true,
    isDefault: true,
    defaultSlot: true,
    environment: "test",
    secretKeyEncrypted: encryptSecret(secretKey),
    hmacEncrypted: encryptSecret(hmac),
    publicKey: "pk_test_example",
    integrationId: "5966344",
    callbackUrl: "https://api.example.test/api/payments/callback",
    apiKeyEncrypted: apiKey === null ? null : encryptSecret(apiKey),
    redirectionUrl: "https://app.example.test/paid",
    createdAt: now,
    updatedAt: now,
    ...rest,
  };
}

export const PRO_PLAN = {
  id: "pp1",
  name: "Pro",
  nameAr: "برو",
  description: "d",
  descriptionAr: "د",
  price: new Prisma.Decimal("100.00"),
  durationDays: 30,
  includesFinancial: true,
  includesTracking: true,
  status: "active",
};

/** A fake gateway adapter that records the credentials of every call (tests never call Paymob). */
export class FakePaymob implements PaymobClient {
  intentions: Array<{ credentials: PaymobIntentionCredentials; input: CreateIntentionInput }> = [];
  inquiries: string[] = [];
  failIntention = false;
  inquiry: (id: string) => Promise<PaymobTransaction> = async () => {
    throw new Error("no inquiry configured");
  };

  async createIntention(credentials: PaymobIntentionCredentials, input: CreateIntentionInput) {
    if (this.failIntention) throw new Error("gateway down");
    this.intentions.push({ credentials, input });
    return { intentionId: `pi_${this.intentions.length}`, clientSecret: `egy_csk_${this.intentions.length}`, orderId: `ord-${this.intentions.length}` };
  }

  async getTransaction(_credentials: { baseUrl: string; apiKey: string }, transactionId: string) {
    this.inquiries.push(transactionId);
    return this.inquiry(transactionId);
  }
}
