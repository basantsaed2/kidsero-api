import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

type Db = Prisma.TransactionClient | typeof prisma;

export type ProFeature = "financial" | "tracking";

/**
 * Active subscription (contract v1.3 §0.10, provisional decision 2):
 * status active AND today (APP_TIMEZONE) <= endDate, endDate inclusive.
 * Computed on every read; no stored flag can go stale.
 */
export function activeSubscriptionWhere(today: string): Prisma.ParentSubscriptionWhereInput {
  return { status: "active", endDate: { gte: today } };
}

function featureWhere(feature: ProFeature): Prisma.ParentSubscriptionWhereInput {
  return feature === "financial" ? { includesFinancial: true } : { includesTracking: true };
}

export const subscriptionsRepository = {
  /** The active subscription with the latest endDate, or null. */
  findActive(parentId: string, today: string, db: Db = prisma) {
    return db.parentSubscription.findFirst({
      where: { parentId, ...activeSubscriptionWhere(today) },
      orderBy: [{ endDate: "desc" }, { createdAt: "desc" }],
    });
  },

  async hasActiveFeature(parentId: string, feature: ProFeature, today: string, db: Db = prisma) {
    const n = await db.parentSubscription.count({
      where: { parentId, ...activeSubscriptionWhere(today), ...featureWhere(feature) },
    });
    return n > 0;
  },

  /** At least one parent linked to the student has an active subscription with the feature. */
  async anyLinkedParentHasFeature(studentId: string, feature: ProFeature, today: string, db: Db = prisma) {
    const n = await db.parentSubscription.count({
      where: {
        ...activeSubscriptionWhere(today),
        ...featureWhere(feature),
        parent: { children: { some: { studentId } } },
      },
    });
    return n > 0;
  },

  /**
   * Row lock on the parent (SELECT ... FOR UPDATE) so two concurrent subscribe
   * calls of the same parent are serialized: the second one sees the first
   * subscription and returns 409.
   */
  async lockParent(tx: Prisma.TransactionClient, parentId: string) {
    await tx.$queryRaw`SELECT id FROM parents WHERE id = ${parentId} FOR UPDATE`;
  },

  /** Conditional extension: only when endDate is still `fromEndDate`. Returns the updated count. */
  async extendEndDate(tx: Prisma.TransactionClient, id: string, fromEndDate: string, toEndDate: string) {
    const res = await tx.parentSubscription.updateMany({
      where: { id, status: "active", endDate: fromEndDate },
      data: { endDate: toEndDate },
    });
    return res.count;
  },

  create(tx: Prisma.TransactionClient, data: Prisma.ParentSubscriptionUncheckedCreateInput) {
    return tx.parentSubscription.create({ data });
  },
};
