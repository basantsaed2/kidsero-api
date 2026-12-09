import { ParentSubscription, Prisma } from "@prisma/client";
import { moneyToNumber } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { getTodayDate } from "../trips/trip-dates";
import { ProFeature, subscriptionsRepository } from "./subscriptions.repository";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Subscription object (contract v1.3 §9.1). Since v1.4 §11.5 paymentReference is
 * removed from every response: the payment id is the reference (kept internally).
 */
export function formatSubscription(s: ParentSubscription) {
  return {
    id: s.id,
    parentPlanId: s.parentPlanId,
    planName: s.planName,
    planNameAr: s.planNameAr,
    price: moneyToNumber(s.price),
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

};
