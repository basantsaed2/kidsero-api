import { randomUUID } from "node:crypto";
import { ParentSubscription, Prisma } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { moneyToNumber } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { addDays, getTodayDate } from "../trips/trip-dates";
import { getPaymentVerifier } from "../payments/payment-verifier";
import { parentPlansRepository } from "../parent-plans/parent-plans.repository";
import { ProFeature, subscriptionsRepository } from "./subscriptions.repository";
import { SubscribeInput } from "./subscriptions.schema";

type Db = Prisma.TransactionClient | typeof prisma;

/** Contract v1.3 §9.1 subscription object. paymentReference = the payments.id. */
export function formatSubscription(s: ParentSubscription) {
  return {
    id: s.id,
    parentPlanId: s.parentPlanId,
    planName: s.planName,
    planNameAr: s.planNameAr,
    price: moneyToNumber(s.price),
    paymentReference: s.paymentId,
    status: s.status,
    includesFinancial: s.includesFinancial,
    includesTracking: s.includesTracking,
    startDate: s.startDate,
    endDate: s.endDate,
  };
}

/** Shape embedded in the super admin parent list (contract v1.3 §5.2). */
export function formatAdminSubscription(s: ParentSubscription) {
  return {
    parentPlanId: s.parentPlanId,
    planName: s.planName,
    planNameAr: s.planNameAr,
    status: s.status,
    startDate: s.startDate,
    endDate: s.endDate,
    includesFinancial: s.includesFinancial,
    includesTracking: s.includesTracking,
  };
}

export const subscriptionsService = {
  /** GET /api/parents/subscription: the active subscription (latest endDate) or null. */
  async getActive(parentId: string) {
    const s = await subscriptionsRepository.findActive(parentId, getTodayDate());
    return s ? formatSubscription(s) : null;
  },

  hasActiveFeature(parentId: string, feature: ProFeature, db: Db = prisma) {
    return subscriptionsRepository.hasActiveFeature(parentId, feature, getTodayDate(), db);
  },

  /** For the bracelet payment (Phase 3): any linked parent with the feature. */
  anyLinkedParentHasFeature(studentId: string, feature: ProFeature, db: Db = prisma) {
    return subscriptionsRepository.anyLinkedParentHasFeature(studentId, feature, getTodayDate(), db);
  },

  /**
   * POST /api/parents/subscribe (contract v1.3 §9.1).
   * One transaction: lock the parent row, 409 if a subscription is active,
   * verify and claim the payment (conditional update), create the snapshot.
   */
  async subscribe(parentId: string, input: SubscribeInput) {
    const plan = await parentPlansRepository.findById(input.parentPlanId);
    if (!plan || plan.status !== "active") throw new NotFoundError("Parent plan not found");

    const verifier = getPaymentVerifier();

    const created = await prisma.$transaction(async (tx) => {
      await subscriptionsRepository.lockParent(tx, parentId);

      const today = getTodayDate();
      const active = await subscriptionsRepository.findActive(parentId, today, tx);
      if (active) throw new ConflictError("You already have an active subscription");

      const subscriptionId = randomUUID();
      const payment = await verifier.verifyAndClaim(tx, {
        reference: input.paymentReference,
        parentId,
        purpose: "subscription",
        amount: plan.price,
        parentPlanId: plan.id,
        studentId: null,
        claimedRef: subscriptionId,
      });

      return subscriptionsRepository.create(tx, {
        id: subscriptionId,
        parentId,
        parentPlanId: plan.id,
        paymentId: payment.paymentId,
        planName: plan.name,
        planNameAr: plan.nameAr,
        price: plan.price,
        durationDays: plan.durationDays,
        includesFinancial: plan.includesFinancial,
        includesTracking: plan.includesTracking,
        status: "active",
        startDate: today,
        endDate: addDays(today, plan.durationDays),
      });
    });

    return formatSubscription(created);
  },
};
