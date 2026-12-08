import { Prisma } from "@prisma/client";
import { env } from "../../config/env";
import { toCents } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { getPaymobClient, PaymobTransaction } from "../../services/paymob";
import { verifyPaymobProcessedHmac } from "../../services/paymob";

/**
 * Paymob "Transaction Processed Callback" (extension, not in contract v1.3).
 * POST /api/payments/paymob/processed?hmac=...  body { type: "TRANSACTION", obj }
 *
 * - 401 when the HMAC is invalid (nothing changes).
 * - Success (success=true, pending=false, not voided/refunded): the amount in
 *   cents and the currency must match our payment, and the transaction is
 *   confirmed with Paymob's inquiry API before the payment becomes "paid".
 *   Amount or currency mismatch → the payment becomes "failed" (warning logged).
 * - Refund or void → the payment becomes "refunded"; if it was already claimed,
 *   it is only logged for manual review (no automatic reversal).
 * - Idempotent on the Paymob transaction id: a duplicate callback is a no-op.
 * - Declined or pending transactions change nothing (Unified Checkout can retry
 *   on the same intention).
 */

export interface CallbackResult {
  status: number;
  message: string;
  data: Record<string, unknown>;
}

type Obj = PaymobTransaction & Record<string, unknown>;

function ok(outcome: string): CallbackResult {
  return { status: 200, message: "success", data: { outcome } };
}

function isRefundOrVoid(o: Obj): boolean {
  return o.is_refunded === true || o.is_voided === true || o.is_refund === true || o.is_void === true;
}

function isSuccessfulPayment(o: Obj): boolean {
  return o.success === true && o.pending === false && !isRefundOrVoid(o);
}

async function findPayment(o: Obj) {
  const ref = o.order?.merchant_order_id;
  if (typeof ref === "string" && ref.length > 0) {
    const p = await prisma.payment.findUnique({ where: { id: ref } });
    if (p) return p;
  }
  const orderId = o.order?.id;
  if (orderId !== undefined && orderId !== null) {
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

export async function handlePaymobProcessedCallback(input: { hmac: unknown; body: unknown }): Promise<CallbackResult> {
  if (env.paymentMode !== "paymob") {
    return { status: 503, message: "Online payments are not configured", data: {} };
  }

  const body = (input.body ?? {}) as { type?: unknown; obj?: unknown };
  if (body.type !== "TRANSACTION" || !body.obj || typeof body.obj !== "object") {
    return ok("ignored");
  }
  const o = body.obj as Obj;

  if (!verifyPaymobProcessedHmac(o, input.hmac, env.paymob.hmacSecret)) {
    console.warn("[payments] Paymob callback rejected: invalid HMAC");
    return { status: 401, message: "Invalid HMAC", data: {} };
  }

  const txId = String(o.id);
  const payment = await findPayment(o);
  if (!payment) {
    console.warn(`[payments] Paymob callback for an unknown payment (transaction ${txId})`);
    return ok("unknown payment");
  }

  if (isRefundOrVoid(o)) {
    const res = await prisma.payment.updateMany({
      where: { id: payment.id, status: { in: ["pending", "paid"] } },
      data: { status: "refunded" },
    });
    if (res.count === 1 && payment.claimedAt) {
      console.warn(
        `[payments] MANUAL REVIEW: payment ${payment.id} was refunded/voided after it was used by ${payment.claimedRef}. No automatic reversal.`
      );
    }
    return ok(res.count === 1 ? "refunded" : "no change");
  }

  if (!isSuccessfulPayment(o)) {
    return ok("not successful");
  }

  if (payment.paymobTransactionId === txId) return ok("duplicate");
  if (payment.status !== "pending") {
    if (payment.status === "paid") {
      console.warn(`[payments] MANUAL REVIEW: payment ${payment.id} received a second successful transaction ${txId}.`);
    }
    return ok("no change");
  }

  const expectedCents = toCents(payment.amount);
  if (Number(o.amount_cents) !== expectedCents || o.currency !== payment.currency) {
    await markFailed(payment.id, txId);
    console.warn(
      `[payments] Paymob amount/currency mismatch on payment ${payment.id}: expected ${expectedCents} ${payment.currency}, got ${String(o.amount_cents)} ${String(o.currency)}`
    );
    return ok("mismatch");
  }

  // Confirm with Paymob's server API before trusting the callback.
  let confirmed: PaymobTransaction;
  try {
    confirmed = await getPaymobClient().getTransaction(txId);
  } catch (err) {
    console.warn(`[payments] Paymob inquiry failed for transaction ${txId}: ${err instanceof Error ? err.message : "error"}`);
    return { status: 503, message: "Could not confirm the transaction, retry later", data: {} };
  }
  if (!sameTransaction(confirmed, o)) {
    console.warn(`[payments] Paymob inquiry does not confirm transaction ${txId} for payment ${payment.id}`);
    return ok("not confirmed");
  }

  try {
    const res = await prisma.payment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: {
        status: "paid",
        paidAt: new Date(),
        paymobTransactionId: txId,
        paymobOrderId: o.order?.id === undefined || o.order?.id === null ? payment.paymobOrderId : String(o.order.id),
      },
    });
    return ok(res.count === 1 ? "paid" : "no change");
  } catch (err) {
    // The transaction id is unique: a concurrent duplicate callback already stored it.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return ok("duplicate");
    throw err;
  }
}

async function markFailed(paymentId: string, txId: string) {
  try {
    await prisma.payment.updateMany({
      where: { id: paymentId, status: "pending" },
      data: { status: "failed", paymobTransactionId: txId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }
}
