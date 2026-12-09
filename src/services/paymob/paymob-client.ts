/**
 * Paymob server API (extension, not in contract v1.3). Endpoints follow
 * Paymob's developer docs (read on 2026-12-08):
 * - Create Intention: POST {base}/v1/intention/, header "Authorization: Token <secret key>",
 *   amount in cents, currency, payment_methods (integration ids), items, billing_data
 *   (first_name, last_name, email, phone_number), special_reference (returned in the
 *   callback as order.merchant_order_id), notification_url, redirection_url.
 *   Response: id, client_secret, intention_order_id.
 * - Transaction inquiry: GET {base}/api/acceptance/transactions/{id} with a Bearer auth
 *   token from POST {base}/api/auth/tokens { api_key }.
 * Credentials are passed on EVERY call (contract v1.4: they belong to the payment
 * method in the database, decrypted in memory only by the caller); this adapter
 * never reads the environment and never logs a credential or a response body.
 * Tests inject a fake client (setPaymobClient); they never call Paymob.
 */

/** Gateway credentials of one integration method (plus platform URLs). */
export interface PaymobIntentionCredentials {
  baseUrl: string;
  secretKey: string;
  /** payment_methods of the intention: integration ids (numbers) or names. */
  integrationIds: Array<number | string>;
  notificationUrl: string;
  redirectionUrl: string;
}

/** Transaction inquiry: auth token from the account API key. */
export interface PaymobInquiryCredentials {
  baseUrl: string;
  apiKey: string;
}

export interface PaymobBilling {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
}

export interface CreateIntentionInput {
  amountCents: number;
  currency: "EGP";
  specialReference: string;
  itemName: string;
  billing: PaymobBilling;
}

export interface PaymobIntention {
  intentionId: string;
  clientSecret: string;
  orderId: string | null;
}

/** Fields of a Paymob transaction the server relies on (same keys as the callback obj). */
export interface PaymobTransaction {
  id: number | string;
  amount_cents: number;
  currency: string;
  success: boolean;
  pending: boolean;
  is_voided?: boolean;
  is_refunded?: boolean;
  is_void?: boolean;
  is_refund?: boolean;
  order?: { id?: number | string; merchant_order_id?: string | null } | null;
}

export interface PaymobClient {
  createIntention(credentials: PaymobIntentionCredentials, input: CreateIntentionInput): Promise<PaymobIntention>;
  getTransaction(credentials: PaymobInquiryCredentials, transactionId: string): Promise<PaymobTransaction>;
}

export class PaymobApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;

async function postJson(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: res.status, ok: res.ok, json };
}

export function createHttpPaymobClient(): PaymobClient {
  return {
    async createIntention(settings, input) {
      const { status, ok, json } = await postJson(
        `${settings.baseUrl}/v1/intention/`,
        { Authorization: `Token ${settings.secretKey}` },
        {
          amount: input.amountCents,
          currency: input.currency,
          payment_methods: settings.integrationIds,
          items: [{ name: input.itemName.slice(0, 50), amount: input.amountCents, quantity: 1 }],
          billing_data: {
            first_name: input.billing.firstName.slice(0, 50),
            last_name: input.billing.lastName.slice(0, 50),
            email: input.billing.email,
            phone_number: input.billing.phoneNumber,
          },
          special_reference: input.specialReference,
          notification_url: settings.notificationUrl,
          ...(settings.redirectionUrl ? { redirection_url: settings.redirectionUrl } : {}),
        }
      );
      // Never log the response body: it contains the client secret.
      if (!ok || !json || typeof json.client_secret !== "string" || json.id === undefined) {
        throw new PaymobApiError(`Paymob intention failed (HTTP ${status})`, status);
      }
      return {
        intentionId: String(json.id),
        clientSecret: json.client_secret,
        orderId: json.intention_order_id === undefined || json.intention_order_id === null ? null : String(json.intention_order_id),
      };
    },

    async getTransaction(settings, transactionId) {
      const auth = await postJson(`${settings.baseUrl}/api/auth/tokens`, {}, { api_key: settings.apiKey });
      const token = auth.json && typeof auth.json.token === "string" ? auth.json.token : null;
      if (!auth.ok || !token) throw new PaymobApiError(`Paymob auth failed (HTTP ${auth.status})`, auth.status);

      const res = await fetch(
        `${settings.baseUrl}/api/acceptance/transactions/${encodeURIComponent(transactionId)}`,
        { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) }
      );
      const json = (await res.json().catch(() => null)) as PaymobTransaction | null;
      if (!res.ok || !json) throw new PaymobApiError(`Paymob transaction inquiry failed (HTTP ${res.status})`, res.status);
      return json;
    },
  };
}

let client: PaymobClient | null = null;

export function getPaymobClient(): PaymobClient {
  if (!client) client = createHttpPaymobClient();
  return client;
}

/** Tests only: inject a fake client (pass null to restore the HTTP client). */
export function setPaymobClient(c: PaymobClient | null): void {
  client = c;
}
