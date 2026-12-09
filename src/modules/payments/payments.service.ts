import { Payment, PaymentMethod } from "@prisma/client";
import { ForbiddenError, NotFoundError } from "../../core/errors/app-error";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { getTodayDate } from "../trips/trip-dates";
import { subscriptionsRepository } from "../subscriptions/subscriptions.repository";
import { PRO_PLAN_REQUIRED_MESSAGE } from "../../core/middlewares/pro-plan.middleware";
import { gatewayCredentials, paymentMethodsService } from "../payment-methods/payment-methods.service";
import { startGatewayPayment } from "./gateway";
import { CreatePaymentInput } from "./payments.schema";

/**
 * Payment object of the extension endpoints. paymentReference stays here: a
 * wallet charge (§9.2) still sends it. Never Paymob ids or card data; the
 * client secret is only returned on create.
 */
export function formatPayment(p: Payment, method?: Pick<PaymentMethod, "id" | "name" | "type"> | null) {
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
    paymentMethodId: p.paymentMethodId,
    paymentMethod: method ? { id: method.id, name: method.name, type: method.type } : null,
    // Set by a super admin decision on a manual payment (v1.4); null otherwise.
    rejectReason: p.status === "rejected" ? p.rejectReason : null,
    decidedAt: p.decidedAt,
    createdAt: p.createdAt,
    paidAt: p.paidAt,
  };
}

export const paymentsService = {
  /**
   * POST /api/parents/payments: a wallet charge through the gateway (v1.4: the
   * credentials of the default active integration method from the database).
   * Order: Pro plan 403, linked student 404, no gateway 409. The payment is
   * created "processing"; the gateway callback makes it "paid", then the parent
   * claims it with POST /wallet/charge { paymentReference } (§9.2, unchanged).
   */
  async create(parentId: string, input: CreatePaymentInput) {
    const parent = await prisma.parent.findUnique({
      where: { id: parentId },
      select: { id: true, name: true, phone: true },
    });
    if (!parent) throw new NotFoundError("Parent not found");

    if (!(await subscriptionsRepository.hasActiveFeature(parentId, "financial", getTodayDate()))) {
      throw new ForbiddenError(PRO_PLAN_REQUIRED_MESSAGE);
    }
    const link = await prisma.parentStudent.findUnique({
      where: { parentId_studentId: { parentId, studentId: input.studentId } },
      select: { id: true },
    });
    if (!link) throw new NotFoundError("Student not found");

    const method = await paymentMethodsService.walletGateway();
    const creds = gatewayCredentials(method);

    const payment = await prisma.payment.create({
      data: {
        parentId,
        purpose: "wallet",
        parentPlanId: null,
        studentId: input.studentId,
        amount: toDecimal(input.amount),
        currency: "EGP",
        status: "processing",
        paymentMethodId: method.id,
      },
    });

    const checkout = await startGatewayPayment(creds, payment, parent, "Kidsero wallet charge");
    const saved = await prisma.payment.findUnique({ where: { id: payment.id } });
    return { ...formatPayment(saved ?? payment, method), checkout };
  },

  /** GET /api/parents/payments/{id}: the parent's OWN payment only (404 otherwise). */
  /**
   * GET /api/parents/payments/{id}: the caller's own payment, a wallet charge or
   * a plan payment (the app reads rejectReason here after a paymentRejected
   * notification). Another parent's or unknown id → 404.
   */
  async getOwn(parentId: string, id: string) {
    const p = await prisma.payment.findUnique({ where: { id }, include: { paymentMethod: { select: { id: true, name: true, type: true } } } });
    if (!p || p.parentId !== parentId) throw new NotFoundError("Payment not found");
    return formatPayment(p, p.paymentMethod);
  },
};
