import { PaymentPurpose, Prisma } from "@prisma/client";
import { env } from "../../config/env";
import { PaymentMode } from "../../config/payment-mode";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { sameMoney } from "../../core/utils/money";

/**
 * Verifies a paymentReference and claims it, inside the caller's transaction.
 * paymentReference = our payments.id. Since contract v1.4 only the wallet charge
 * (§9.2) uses it: parent plans are paid through POST /subscribe (§11.5).
 *
 * Errors: 404 unknown payment or another parent's payment; 400 "Payment does
 * not match this request" (other purpose, amount, plan or student); 409 already
 * claimed; 400 "Payment not completed" when not paid.
 */
export interface PaymentClaimRequest {
  reference: string;
  parentId: string;
  purpose: PaymentPurpose;
  amount: Prisma.Decimal;
  parentPlanId: string | null;
  studentId: string | null;
  /** The id of the subscription or wallet transaction being created. */
  claimedRef: string;
}

export interface PaymentVerifier {
  readonly mode: PaymentMode;
  verifyAndClaim(tx: Prisma.TransactionClient, req: PaymentClaimRequest): Promise<{ paymentId: string }>;
}

type PaymentRow = {
  id: string;
  parentId: string;
  purpose: PaymentPurpose;
  amount: Prisma.Decimal;
  parentPlanId: string | null;
  studentId: string | null;
  status: string;
  claimedAt: Date | null;
};

function assertMatches(p: PaymentRow, req: PaymentClaimRequest) {
  if (p.parentId !== req.parentId) throw new NotFoundError("Payment not found");
  const matches =
    p.purpose === req.purpose &&
    sameMoney(p.amount, req.amount) &&
    (req.purpose === "subscription" ? p.parentPlanId === req.parentPlanId : p.studentId === req.studentId);
  if (!matches) throw new BadRequestError("Payment does not match this request");
  if (p.claimedAt) throw new ConflictError("Payment reference already used");
}

/** Conditional claim: only one caller can ever set claimedAt (claimedAt IS NULL). */
async function claim(tx: Prisma.TransactionClient, id: string, claimedRef: string, extra: Prisma.PaymentUpdateManyMutationInput = {}) {
  const now = new Date();
  const res = await tx.payment.updateMany({
    where: { id, claimedAt: null, status: extra.status ? { in: ["pending", "processing", "paid"] } : "paid" },
    data: { claimedAt: now, claimedRef, ...extra },
  });
  if (res.count !== 1) throw new ConflictError("Payment reference already used");
}

/** Production verifier: only a payment made "paid" by a verified gateway callback is accepted. */
export const paymobPaymentVerifier: PaymentVerifier = {
  mode: "verified",
  async verifyAndClaim(tx, req) {
    const p = await tx.payment.findUnique({ where: { id: req.reference } });
    if (!p) throw new NotFoundError("Payment not found");
    assertMatches(p, req);
    if (p.status !== "paid") throw new BadRequestError("Payment not completed");
    await claim(tx, p.id, req.claimedRef);
    return { paymentId: p.id };
  },
};

/**
 * Development and test verifier (NEVER in production since v1.4). It trusts the reference: an unknown reference
 * creates a paid, claimed payment row with that id, so a reused reference is
 * still rejected with 409 (payments.id is the primary key).
 */
export const trustingPaymentVerifier: PaymentVerifier = {
  mode: "trusting",
  async verifyAndClaim(tx, req) {
    const p = await tx.payment.findUnique({ where: { id: req.reference } });
    if (p) {
      assertMatches(p, req);
      await claim(tx, p.id, req.claimedRef, { status: "paid", paidAt: new Date() });
      return { paymentId: p.id };
    }
    const now = new Date();
    try {
      await tx.payment.create({
        data: {
          id: req.reference,
          parentId: req.parentId,
          purpose: req.purpose,
          parentPlanId: req.parentPlanId,
          studentId: req.studentId,
          amount: req.amount,
          currency: "EGP",
          status: "paid",
          paidAt: now,
          claimedAt: now,
          claimedRef: req.claimedRef,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictError("Payment reference already used");
      }
      throw err;
    }
    return { paymentId: req.reference };
  },
};

let override: PaymentVerifier | null = null;

export function getPaymentVerifier(): PaymentVerifier {
  if (override) return override;
  return env.paymentMode === "verified" ? paymobPaymentVerifier : trustingPaymentVerifier;
}

/** Tests only. */
export function setPaymentVerifier(v: PaymentVerifier | null): void {
  override = v;
}
