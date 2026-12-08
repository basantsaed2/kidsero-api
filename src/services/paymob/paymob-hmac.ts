import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * HMAC of Paymob's "Transaction Processed Callback" (POST, JSON body
 * { type: "TRANSACTION", obj: {...} }, hmac in the `hmac` query parameter).
 *
 * Source: Paymob developer docs, "HMAC Transaction Callback"
 * (https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback,
 * last updated June 1, 2026, read on 2026-12-08). The keys below are copied in
 * the documented order. For the Processed (POST) callback the docs use `obj.id`
 * and `order.id` (the nested order object). The values are concatenated without
 * a separator and signed with HMAC-SHA512 using the HMAC secret. The result is
 * compared with the `hmac` query parameter.
 */
export const PAYMOB_PROCESSED_HMAC_FIELDS = [
  "amount_cents",
  "created_at",
  "currency",
  "error_occured",
  "has_parent_transaction",
  "id",
  "integration_id",
  "is_3d_secure",
  "is_auth",
  "is_capture",
  "is_refunded",
  "is_standalone_payment",
  "is_voided",
  "order.id",
  "owner",
  "pending",
  "source_data.pan",
  "source_data.sub_type",
  "source_data.type",
  "success",
] as const;

function valueAt(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/**
 * Booleans become "true"/"false" (the docs' sample string shows lowercase).
 * null/undefined become "" (provisional: the docs do not say; to confirm with a
 * real wallet or kiosk callback, where source_data.pan may be null).
 */
function stringifyValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

/** The documented concatenated string for a Processed callback `obj`. */
export function paymobProcessedHmacString(obj: unknown): string {
  return PAYMOB_PROCESSED_HMAC_FIELDS.map((f) => stringifyValue(valueAt(obj, f))).join("");
}

export function computePaymobProcessedHmac(obj: unknown, hmacSecret: string): string {
  return createHmac("sha512", hmacSecret).update(paymobProcessedHmacString(obj), "utf8").digest("hex");
}

/** Constant-time comparison with the `hmac` query parameter. */
export function verifyPaymobProcessedHmac(obj: unknown, received: unknown, hmacSecret: string): boolean {
  if (typeof received !== "string" || received.length === 0 || !hmacSecret) return false;
  const expected = Buffer.from(computePaymobProcessedHmac(obj, hmacSecret), "utf8");
  const got = Buffer.from(received.trim().toLowerCase(), "utf8");
  if (got.length !== expected.length) return false;
  return timingSafeEqual(expected, got);
}
