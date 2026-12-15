import { randomUUID } from "node:crypto";
import { Payment, PaymentMethod, Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage, isAllowedImageMime } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { prisma } from "../../prisma/client";
import { addDays, getTodayDate } from "../trips/trip-dates";
import { parentPlansRepository } from "../parent-plans/parent-plans.repository";
import { paymentMethodsRepository } from "../payment-methods/payment-methods.repository";
import { gatewayCredentials } from "../payment-methods/payment-methods.service";
import { GatewayCheckout, startGatewayPayment } from "../payments/gateway";
import { subscriptionsRepository } from "../subscriptions/subscriptions.repository";
import { formatSubscription } from "../subscriptions/subscriptions.service";
import { createPaymentNotification } from "../../services/notifications/parent-notifications";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { creditWalletFromPayment } from "../wallets/wallets.service";
import { AdminPaymentRow, parentPaymentsRepository } from "./parent-payments.repository";
import { AdminParentPaymentListQuery, SubscribeInput } from "./parent-payments.schema";

/**
 * Parent plan payments (contract v1.4 §11.5, replaces POST /subscribe of §9.1).
 *
 * - manual: payment `pending` with a receipt; the super admin approves (the plan
 *   starts on the approval day) or rejects.
 * - integration: payment `processing`; the gateway callback makes it `paid` and
 *   starts the plan, or `failed`.
 * The amount always comes from the plan in the database; the plan name, price,
 * duration and flags are snapshotted on the payment and copied to the
 * subscription when it starts. The payment id is the subscription's reference.
 */

const ALREADY_ACTIVE = "You already have an active subscription";
const PARENT_ALREADY_ACTIVE = "The parent already has an active subscription";

const methodError = () =>
  new BadRequestError("Validation failed", [{ field: "paymentMethodId", message: "Payment method not found or inactive" }]);

function receiptUrl(p: Pick<Payment, "receipt">) {
  return fileStorage.getPublicUrl(p.receipt);
}

function formatSubscribeResponse(
  payment: Payment,
  method: Pick<PaymentMethod, "id" | "name" | "type">,
  subscription: ReturnType<typeof formatSubscription> | null,
  checkout: GatewayCheckout | null
) {
  return {
    paymentId: payment.id,
    status: payment.status,
    amount: moneyToNumber(payment.amount),
    paymentMethod: { id: method.id, name: method.name, type: method.type },
    receipt: method.type === "manual" ? receiptUrl(payment) : null,
    subscription,
    // Additive (v1.4 §11.5 "the parent app uses publicKey, integrationId and environment to open the gateway").
    ...(checkout ? { checkout } : {}),
  };
}

/** §11.5 admin item. receipt is null for an integration payment. */
export function formatAdminPayment(p: AdminPaymentRow) {
  return {
    id: p.id,
    purpose: p.purpose,
    status: p.status,
    amount: moneyToNumber(p.amount),
    receipt: p.paymentMethod?.type === "integration" ? null : receiptUrl(p),
    createdAt: p.createdAt,
    decidedAt: p.decidedAt,
    rejectReason: p.rejectReason,
    parent: { id: p.parent.id, name: p.parent.name, phone: p.parent.phone },
    parentPlan: p.parentPlanId
      ? {
          id: p.parentPlanId,
          name: p.planName ?? p.parentPlan?.name ?? null,
          nameAr: p.planNameAr ?? p.parentPlan?.nameAr ?? null,
          // The price the parent pays is the plan price snapshotted on the payment.
          price: moneyToNumber(p.amount),
        }
      : null,
    student: p.student ? { id: p.student.id, name: p.student.name, studentCode: p.student.studentCode } : null,
    paymentMethod: p.paymentMethod
      ? { id: p.paymentMethod.id, name: p.paymentMethod.name, nameAr: p.paymentMethod.nameAr, type: p.paymentMethod.type }
      : null,
  };
}

/**
 * Starts the subscription paid by `payment` (inside the caller's transaction,
 * the parent row already locked, no active subscription). Uses the plan
 * snapshot stored on the payment. Returns the new subscription.
 */
export async function startSubscriptionFromPayment(tx: Prisma.TransactionClient, payment: Payment, subscriptionId: string, today: string) {
  if (payment.planName === null || payment.planNameAr === null || payment.durationDays === null || payment.includesFinancial === null || payment.includesTracking === null) {
    throw new Error(`Payment ${payment.id} has no plan snapshot`);
  }
  return subscriptionsRepository.create(tx, {
    id: subscriptionId,
    parentId: payment.parentId,
    parentPlanId: payment.parentPlanId,
    paymentId: payment.id,
    planName: payment.planName,
    planNameAr: payment.planNameAr,
    price: payment.amount,
    durationDays: payment.durationDays,
    includesFinancial: payment.includesFinancial,
    includesTracking: payment.includesTracking,
    status: "active",
    startDate: today,
    endDate: addDays(today, payment.durationDays),
  });
}

export const parentPaymentsService = {
  /** POST /api/parents/subscribe (§11.5). 201 with the payment; subscription null until the plan starts. */
  async subscribe(parentId: string, input: SubscribeInput) {
    const method = await paymentMethodsRepository.findById(input.paymentMethodId);
    if (!method || !method.isActive) throw methodError();
    if (method.type === "manual" && !input.receipt) {
      throw new BadRequestError("Validation failed", [{ field: "receipt", message: "receipt is required for a manual payment method" }]);
    }
    if (method.type === "integration" && input.receipt) {
      throw new BadRequestError("Validation failed", [{ field: "receipt", message: "receipt is not allowed for an integration payment method" }]);
    }
    // Decided: images only (jpeg, jpg, png, max 5 MB per §0.6); a PDF is 400. Size is checked when saving.
    if (input.receipt && !isAllowedImageMime(input.receipt.mimeType)) {
      throw new BadRequestError("Validation failed", [{ field: "receipt", message: "receipt must be an image (jpeg, jpg, png)" }]);
    }

    const plan = await parentPlansRepository.findById(input.parentPlanId);
    if (!plan || plan.status !== "active") throw new NotFoundError("Parent plan not found");

    const parent = await prisma.parent.findUnique({ where: { id: parentId }, select: { id: true, name: true, phone: true } });
    if (!parent) throw new NotFoundError("Parent not found");

    // Decrypt before any write (in memory only); a broken method fails before a row exists.
    const creds = method.type === "integration" ? gatewayCredentials(method) : null;
    // §0.6 FileUpload, images only; saved before the transaction, removed if it fails.
    const receiptPath = method.type === "manual" && input.receipt ? await fileStorage.save("receipts", input.receipt, "receipt") : null;

    let payment: Payment;
    try {
      payment = await prisma.$transaction(async (tx) => {
        await subscriptionsRepository.lockParent(tx, parentId);
        if (await subscriptionsRepository.findActive(parentId, getTodayDate(), tx)) throw new ConflictError(ALREADY_ACTIVE);
        return parentPaymentsRepository.create(tx, {
          parentId,
          purpose: "subscription",
          parentPlanId: plan.id,
          studentId: null,
          amount: plan.price,
          currency: "EGP",
          status: method.type === "manual" ? "pending" : "processing",
          paymentMethodId: method.id,
          receipt: receiptPath,
          planName: plan.name,
          planNameAr: plan.nameAr,
          durationDays: plan.durationDays,
          includesFinancial: plan.includesFinancial,
          includesTracking: plan.includesTracking,
        });
      });
    } catch (err) {
      if (receiptPath) await fileStorage.delete(receiptPath);
      throw err;
    }

    if (!creds) return formatSubscribeResponse(payment, method, null, null);
    const checkout = await startGatewayPayment(creds, payment, parent, `Kidsero ${plan.name}`);
    return formatSubscribeResponse(payment, method, null, checkout);
  },

  /** GET /api/superadmin/parent-payments (§11.5): subscription and wallet payments. */
  async listForAdmin(query: AdminParentPaymentListQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await parentPaymentsRepository.findManyForAdmin({
      skip,
      take: limit,
      status: query.status,
      type: query.type,
      purpose: query.purpose,
    });
    return buildPaginatedResult(items.map(formatAdminPayment), total, page, limit);
  },

  /**
   * POST /parent-payments/{id}/approve. Only a manual payment in pending (409
   * otherwise). Supports both subscription and wallet payments.
   */
  async approve(adminId: string, id: string) {
    const first = await prisma.payment.findUnique({ where: { id } });
    if (!first || (first.purpose !== "subscription" && first.purpose !== "wallet")) {
      throw new NotFoundError("Payment not found");
    }

    await prisma.$transaction(async (tx) => {
      await subscriptionsRepository.lockParent(tx, first.parentId);
      // Re-read under the lock: another admin may have decided it meanwhile.
      const p = await tx.payment.findUnique({ where: { id } });
      const method = p?.paymentMethodId ? await tx.paymentMethod.findUnique({ where: { id: p.paymentMethodId } }) : null;
      if (!p || method?.type !== "manual" || p.status !== "pending") {
        throw new ConflictError("Only a pending manual payment can be approved");
      }

      const now = new Date();
      if (p.purpose === "subscription") {
        const today = getTodayDate();
        if (await subscriptionsRepository.findActive(p.parentId, today, tx)) throw new ConflictError(PARENT_ALREADY_ACTIVE);

        const subscriptionId = randomUUID();
        const res = await parentPaymentsRepository.decide(tx, id, "pending", {
          status: "approved",
          decidedAt: now,
          decidedByAdminId: adminId,
          claimedAt: now,
          claimedRef: subscriptionId,
        });
        if (res.count !== 1) throw new ConflictError("Only a pending manual payment can be approved");
        await startSubscriptionFromPayment(tx, p, subscriptionId, today);
        await createPaymentNotification(tx, { parentId: p.parentId, paymentId: p.id, alertType: "paymentApproved" });
      } else {
        if (!p.studentId) throw new ConflictError("Wallet payment is missing studentId");
        const walletTxId = randomUUID();
        const res = await parentPaymentsRepository.decide(tx, id, "pending", {
          status: "approved",
          decidedAt: now,
          decidedByAdminId: adminId,
          claimedAt: now,
          claimedRef: walletTxId,
        });
        if (res.count !== 1) throw new ConflictError("Only a pending manual payment can be approved");
        await creditWalletFromPayment(
          tx,
          { id: p.id, parentId: p.parentId, studentId: p.studentId, amount: p.amount },
          { panel: "superadmin", id: adminId },
          walletTxId
        );
        await createPaymentNotification(tx, { parentId: p.parentId, paymentId: p.id, studentId: p.studentId, alertType: "paymentApproved" });
      }
    });
    kickPushDispatch();

    const saved = await parentPaymentsRepository.findForAdmin(id);
    return formatAdminPayment(saved!);
  },

  /**
   * POST /parent-payments/{id}/reject { reason }. Only a manual payment in
   * pending (409 otherwise). One transaction: conditional pending → rejected,
   * then the paymentRejected notification (extension) and its push outbox rows.
   */
  async reject(adminId: string, id: string, reason: string) {
    const p = await prisma.payment.findUnique({ where: { id } });
    if (!p || (p.purpose !== "subscription" && p.purpose !== "wallet")) {
      throw new NotFoundError("Payment not found");
    }
    const method = p.paymentMethodId ? await paymentMethodsRepository.findById(p.paymentMethodId) : null;
    if (method?.type !== "manual" || p.status !== "pending") {
      throw new ConflictError("Only a pending manual payment can be rejected");
    }
    await prisma.$transaction(async (tx) => {
      // Same lock as approve: decisions on one parent's payments are serialized.
      await subscriptionsRepository.lockParent(tx, p.parentId);
      const res = await parentPaymentsRepository.decide(tx, id, "pending", {
        status: "rejected",
        rejectReason: reason,
        decidedAt: new Date(),
        decidedByAdminId: adminId,
      });
      if (res.count !== 1) throw new ConflictError("Only a pending manual payment can be rejected");
      await createPaymentNotification(tx, {
        parentId: p.parentId,
        paymentId: p.id,
        studentId: p.purpose === "wallet" ? p.studentId : null,
        alertType: "paymentRejected",
      });
    });
    kickPushDispatch();
    const saved = await parentPaymentsRepository.findForAdmin(id);
    return formatAdminPayment(saved!);
  },
};
