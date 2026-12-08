import { Payment } from "@prisma/client";
import { env } from "../../config/env";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "../../core/errors/app-error";
import { moneyToNumber, toCents, toDecimal } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { getTodayDate } from "../trips/trip-dates";
import { parentPlansRepository } from "../parent-plans/parent-plans.repository";
import { subscriptionsRepository } from "../subscriptions/subscriptions.repository";
import { PRO_PLAN_REQUIRED_MESSAGE } from "../../core/middlewares/pro-plan.middleware";
import { getPaymobClient } from "../../services/paymob";
import { CreatePaymentInput } from "./payments.schema";

/** Never exposes Paymob ids or card data; the client secret is only returned on create. */
export function formatPayment(p: Payment) {
  return {
    id: p.id,
    paymentReference: p.id,
    purpose: p.purpose,
    parentPlanId: p.parentPlanId,
    studentId: p.studentId,
    amount: moneyToNumber(p.amount),
    currency: p.currency,
    status: p.status,
    claimed: p.claimedAt !== null,
    createdAt: p.createdAt,
    paidAt: p.paidAt,
  };
}

/** Billing data required by the Intention API. Parents have no email in the contract (provisional placeholder). */
function billingFor(parent: { id: string; name: string; phone: string }) {
  const parts = parent.name.trim().split(/\s+/);
  const firstName = parts[0] || "Parent";
  const lastName = parts.slice(1).join(" ") || firstName;
  return {
    firstName,
    lastName,
    email: `parent-${parent.id}@no-email.kidsero.invalid`,
    phoneNumber: parent.phone,
  };
}

function checkoutUrl(publicKey: string, clientSecret: string): string {
  const url = new URL(env.paymob.checkoutUrl);
  url.searchParams.set("publicKey", publicKey);
  url.searchParams.set("clientSecret", clientSecret);
  return url.toString();
}

export const paymentsService = {
  /**
   * POST /api/parents/payments. Creates a pending payment, then a Paymob
   * intention for exactly that amount (integer cents, EGP). The subscription
   * amount is the plan price from the database, never from the client.
   */
  async create(parentId: string, input: CreatePaymentInput) {
    if (env.paymentMode !== "paymob") {
      throw new AppError(503, "Online payments are not configured");
    }

    const parent = await prisma.parent.findUnique({
      where: { id: parentId },
      select: { id: true, name: true, phone: true },
    });
    if (!parent) throw new NotFoundError("Parent not found");

    const today = getTodayDate();
    let data: { purpose: "subscription" | "wallet"; amount: ReturnType<typeof toDecimal>; parentPlanId: string | null; studentId: string | null; itemName: string };

    if (input.purpose === "subscription") {
      const plan = await parentPlansRepository.findById(input.parentPlanId);
      if (!plan || plan.status !== "active") throw new NotFoundError("Parent plan not found");
      if (await subscriptionsRepository.findActive(parentId, today)) {
        throw new ConflictError("You already have an active subscription");
      }
      data = { purpose: "subscription", amount: plan.price, parentPlanId: plan.id, studentId: null, itemName: `Kidsero ${plan.name}` };
    } else {
      if (!(await subscriptionsRepository.hasActiveFeature(parentId, "financial", today))) {
        throw new ForbiddenError(PRO_PLAN_REQUIRED_MESSAGE);
      }
      const link = await prisma.parentStudent.findUnique({
        where: { parentId_studentId: { parentId, studentId: input.studentId } },
        select: { id: true },
      });
      if (!link) throw new NotFoundError("Student not found");
      data = { purpose: "wallet", amount: toDecimal(input.amount), parentPlanId: null, studentId: input.studentId, itemName: "Kidsero wallet charge" };
    }

    const payment = await prisma.payment.create({
      data: {
        parentId,
        purpose: data.purpose,
        parentPlanId: data.parentPlanId,
        studentId: data.studentId,
        amount: data.amount,
        currency: "EGP",
        status: "pending",
      },
    });

    let intention;
    try {
      intention = await getPaymobClient().createIntention({
        amountCents: toCents(payment.amount),
        currency: "EGP",
        specialReference: payment.id,
        itemName: data.itemName,
        billing: billingFor(parent),
      });
    } catch (err) {
      await prisma.payment.updateMany({ where: { id: payment.id, status: "pending" }, data: { status: "failed" } });
      console.warn(`[payments] Paymob intention failed for payment ${payment.id}: ${err instanceof Error ? err.message : "error"}`);
      throw new AppError(502, "Payment provider is unavailable, please try again");
    }

    const saved = await prisma.payment.update({
      where: { id: payment.id },
      data: { paymobOrderId: intention.orderId },
    });

    return {
      ...formatPayment(saved),
      checkout: {
        publicKey: env.paymob.publicKey,
        clientSecret: intention.clientSecret,
        checkoutUrl: checkoutUrl(env.paymob.publicKey, intention.clientSecret),
      },
    };
  },

  /** GET /api/parents/payments/{id}: the parent's OWN payment only (404 otherwise). */
  async getOwn(parentId: string, id: string) {
    const p = await prisma.payment.findUnique({ where: { id } });
    if (!p || p.parentId !== parentId) throw new NotFoundError("Payment not found");
    return formatPayment(p);
  },
};
