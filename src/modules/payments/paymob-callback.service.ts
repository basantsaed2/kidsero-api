import { randomUUID } from "node:crypto";
import { Payment, PaymentStatus, Prisma } from "@prisma/client";
import { PAYMOB_API_ORIGIN } from "../../config/constants";
import { toCents } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { getPaymobClient, PaymobTransaction, verifyPaymobProcessedHmac } from "../../services/paymob";
import { addDays, getTodayDate } from "../trips/trip-dates";
import { paymentMethodsRepository } from "../payment-methods/payment-methods.repository";
import { storedApiKey, storedHmac } from "../payment-methods/payment-methods.service";
import { subscriptionsRepository } from "../subscriptions/subscriptions.repository";
import { startSubscriptionFromPayment } from "../parent-payments/parent-payments.service";
import { creditWalletFromPayment } from "../wallets/wallets.service";

/**
 * Public gateway callback (contract v1.4 §11.5): POST /api/payments/callback
 * (alias: /api/payments/paymob/processed). The body is Paymob's "Transaction
 * Processed Callback" { type: "TRANSACTION", obj }, hmac in the query string.
 *
 * - The payment is looked up from obj.order.merchant_order_id (= our
 *   special_reference = payments.id), UNTRUSTED until the HMAC is checked with
 *   the stored HMAC of THAT payment's method (HMAC-SHA512, timingSafeEqual).
 *   Unknown payment, no method, malformed body or invalid HMAC → 400 with the
 *   same message and NO change (the response never says whether it exists).
 * - Valid success: amount (cents) and currency must match our record (else
 *   failed), then, when the method has an API key, the transaction is
 *   confirmed with Paymob's inquiry API (skipped without one); then
 *   ONE transaction: the payment becomes paid and, for a parent plan, the
 *   subscription starts (startDate = that day in APP_TIMEZONE). A parent who
 *   already has an active subscription (decided): that subscription is
 *   EXTENDED by the paid plan's durationDays (endDate + N calendar days; it
 *   keeps its own plan and flags) and the payment is linked to it (claimedRef).
 * - Valid failure (declined): failed, no subscription. A later successful retry
 *   on the same checkout still marks it paid (provisional).
 * - Refund or void: refunded (a claimed payment is only logged, no reversal).
 * - Idempotent on the gateway transaction id: a duplicate is a no-op (200).
 */

export interface CallbackResult {
  status: number;
  message: string;
  data: Record<string, unknown>;
}

export const INVALID_CALLBACK_MESSAGE = "Invalid payment callback";

type Obj = PaymobTransaction & Record<string, unknown>;

/** Statuses a gateway result can still move (failed only after a decline: no transaction id stored). */
const OPEN_STATUSES: PaymentStatus[] = ["processing", "pending", "failed"];

const ok = (outcome: string): CallbackResult => ({ status: 200, message: "success", data: { outcome } });
const invalid = (): CallbackResult => ({ status: 400, message: INVALID_CALLBACK_MESSAGE, data: {} });

function isRefundOrVoid(o: Obj): boolean {
  return o.is_refunded === true || o.is_voided === true || o.is_refund === true || o.is_void === true;
}

function isSuccessfulPayment(o: Obj): boolean {
  return o.success === true && o.pending === false && !isRefundOrVoid(o);
}

/** Untrusted lookup: merchant_order_id first, then the gateway order id. */
async function findPayment(o: Obj): Promise<Payment | null> {
  const ref = o.order?.merchant_order_id;
  if (typeof ref === "string" && ref.length > 0 && ref.length <= 191) {
    const p = await prisma.payment.findUnique({ where: { id: ref } });
    if (p) return p;
  }
  const orderId = o.order?.id;
  if ((typeof orderId === "string" || typeof orderId === "number") && String(orderId).length <= 64) {
    return prisma.payment.findFirst({ where: { paymobOrderId: String(orderId) } });
  }
  return null;
}

function sameTransaction(a: PaymobTransaction, b: Obj): boolean {
  return (
    String(a.id) === String(b.id) &&
    a.success === true &&
    a.pending === false &&
    !(a.is_voided || a.is_refunded || a.is_void || a.is_refund) &&
    Number(a.amount_cents) === Number(b.amount_cents) &&
    a.currency === b.currency &&
    String(a.order?.id ?? "") === String(b.order?.id ?? "")
  );
}

/** The subscription changed between the read and the conditional update (never expected under the parent lock). */
class SubscriptionChangedError extends Error {}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

export async function handlePaymentCallback(input: { hmac: unknown; body: unknown }): Promise<CallbackResult> {
  const body = (input.body ?? {}) as { type?: unknown; obj?: unknown };
  if (body.type !== "TRANSACTION" || !body.obj || typeof body.obj !== "object") return invalid();
  const o = body.obj as Obj;

  const payment = await findPayment(o);
  const method = payment?.paymentMethodId ? await paymentMethodsRepository.findById(payment.paymentMethodId) : null;
  const secret = method ? storedHmac(method) : null;
  if (!payment || !secret || !verifyPaymobProcessedHmac(o, input.hmac, secret)) {
    console.warn("[payments] gateway callback rejected (unknown payment or invalid HMAC)");
    return invalid();
  }

  const txId = String(o.id);

  if (isRefundOrVoid(o)) {
    const res = await prisma.payment.updateMany({
      where: { id: payment.id, status: { in: ["processing", "pending", "paid"] } },
      data: { status: "refunded" },
    });
    if (res.count === 1 && payment.claimedAt) {
      console.warn(`[payments] MANUAL REVIEW: payment ${payment.id} was refunded/voided after it was used by ${payment.claimedRef}. No automatic reversal.`);
    }
    return ok(res.count === 1 ? "refunded" : "no change");
  }

  if (payment.paymobTransactionId === txId) return ok("duplicate");
  if (!OPEN_STATUSES.includes(payment.status) || payment.paymobTransactionId !== null) {
    if (payment.status === "paid" && isSuccessfulPayment(o)) {
      console.warn(`[payments] MANUAL REVIEW: payment ${payment.id} received a second successful transaction ${txId}.`);
    }
    return ok("no change");
  }

  if (!isSuccessfulPayment(o)) {
    if (o.pending === true) return ok("pending");
    // A declined attempt: failed, no subscription (no transaction id stored, so a retry can still succeed).
    const res = await prisma.payment.updateMany({
      where: { id: payment.id, status: { in: ["processing", "pending"] }, paymobTransactionId: null },
      data: { status: "failed" },
    });
    return ok(res.count === 1 ? "failed" : "no change");
  }

  const expectedCents = toCents(payment.amount);
  if (Number(o.amount_cents) !== expectedCents || o.currency !== payment.currency) {
    try {
      await prisma.payment.updateMany({
        where: { id: payment.id, status: { in: OPEN_STATUSES }, paymobTransactionId: null },
        data: { status: "failed", paymobTransactionId: txId },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
    console.warn(
      `[payments] gateway amount/currency mismatch on payment ${payment.id}: expected ${expectedCents} ${payment.currency}, got ${String(o.amount_cents)} ${String(o.currency)}`
    );
    return ok("mismatch");
  }

  // Confirm with the gateway's inquiry API when THIS method has an API key
  // (read from the database now; skipped without one: the HMAC, the amount,
  // the currency and the unique transaction id are still enforced).
  const apiKey = method ? storedApiKey(method) : null;
  if (apiKey) {
    let confirmed: PaymobTransaction;
    try {
      confirmed = await getPaymobClient().getTransaction({ baseUrl: PAYMOB_API_ORIGIN, apiKey }, txId);
    } catch (err) {
      console.warn(`[payments] inquiry failed for transaction ${txId}: ${err instanceof Error ? err.message : "error"}`);
      return { status: 503, message: "Could not confirm the transaction, retry later", data: {} };
    }
    if (!sameTransaction(confirmed, o)) {
      console.warn(`[payments] inquiry does not confirm transaction ${txId} for payment ${payment.id}`);
      return ok("not confirmed");
    }
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      await subscriptionsRepository.lockParent(tx, payment.parentId);
      const today = getTodayDate();
      const now = new Date();
      const orderId = o.order?.id === undefined || o.order?.id === null ? payment.paymobOrderId : String(o.order.id);

      // Re-read inside the transaction (parent row locked): the subscription may
      // have been created, extended or expired since the callback started.
      let subscriptionId: string | null = null;
      let extend: { id: string; endDate: string } | null = null;
      let walletTxId: string | null = null;
      if (payment.purpose === "subscription") {
        const active = await subscriptionsRepository.findActive(payment.parentId, today, tx);
        if (active) {
          extend = { id: active.id, endDate: active.endDate };
          subscriptionId = active.id;
        } else {
          subscriptionId = randomUUID();
        }
      } else if (payment.purpose === "wallet" && payment.studentId) {
        walletTxId = randomUUID();
      }

      const claimedRef = subscriptionId ?? walletTxId;
      const res = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: OPEN_STATUSES }, paymobTransactionId: null },
        data: {
          status: "paid",
          paidAt: now,
          paymobTransactionId: txId,
          paymobOrderId: orderId,
          ...(claimedRef ? { claimedAt: now, claimedRef } : {}),
        },
      });
      if (res.count !== 1) return "no change";
      if (extend) {
        if (payment.durationDays === null) throw new Error(`Payment ${payment.id} has no plan snapshot`);
        // Conditional on the endDate just read, so a concurrent change can never be overwritten.
        const ext = await subscriptionsRepository.extendEndDate(tx, extend.id, extend.endDate, addDays(extend.endDate, payment.durationDays));
        if (ext !== 1) throw new SubscriptionChangedError();
        return "paid, subscription extended";
      }
      if (subscriptionId) {
        await startSubscriptionFromPayment(tx, payment, subscriptionId, today);
        return "paid, subscription started";
      }
      if (walletTxId && payment.studentId) {
        await creditWalletFromPayment(
          tx,
          { id: payment.id, parentId: payment.parentId, studentId: payment.studentId, amount: payment.amount },
          { panel: "parent", id: payment.parentId },
          walletTxId
        );
        return "paid, wallet charged";
      }
      return "paid";
    });
    return ok(outcome);
  } catch (err) {
    // The transaction id is unique: a concurrent duplicate callback already stored it.
    if (isUniqueViolation(err)) return ok("duplicate");
    // Rolled back, nothing changed: the gateway retries the callback.
    if (err instanceof SubscriptionChangedError) {
      return { status: 503, message: "Could not confirm the transaction, retry later", data: {} };
    }
    throw err;
  }
}

/** @deprecated name kept for the /paymob/processed alias. */
export const handlePaymobProcessedCallback = handlePaymentCallback;
