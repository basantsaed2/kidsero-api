import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { getTodayDate } from "../trips/trip-dates";
import { activeSubscriptionWhere } from "../subscriptions/subscriptions.repository";
import { formatAdminSubscription } from "../subscriptions/subscriptions.service";
import { AdminParentListQuery } from "./parents.schema";

/**
 * GET /api/superadmin/parents (contract v1.3 §5.2). Read-only, platform-wide.
 * subscription = the active subscription with the latest endDate, or null.
 */
export const parentsAdminService = {
  async list(query: AdminParentListQuery) {
    const { page, limit, skip, search } = parsePagination(query as Record<string, unknown>);
    const today = getTodayDate();
    const active = activeSubscriptionWhere(today);

    const where: Prisma.ParentWhereInput = {};
    if (search) where.OR = [{ name: { contains: search } }, { phone: { contains: search } }];
    if (query.hasActivePlan === "true") where.subscriptions = { some: active };
    if (query.hasActivePlan === "false") where.subscriptions = { none: active };

    const [rows, total] = await Promise.all([
      prisma.parent.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          phone: true,
          alternativePhone: true,
          image: true,
          children: {
            orderBy: { createdAt: "asc" },
            select: {
              student: {
                select: {
                  id: true,
                  name: true,
                  studentCode: true,
                  walletBalance: true,
                  organization: { select: { name: true, nameAr: true } },
                },
              },
            },
          },
          subscriptions: {
            where: active,
            orderBy: [{ endDate: "desc" }, { createdAt: "desc" }],
            take: 1,
          },
        },
      }),
      prisma.parent.count({ where }),
    ]);

    const items = rows.map((p) => {
      const walletAmount = p.children.reduce(
        (sum, { student: s }) => sum.add(s.walletBalance ?? 0),
        new Prisma.Decimal(0)
      );
      return {
        id: p.id,
        name: p.name,
        phone: p.phone,
        alternativePhone: p.alternativePhone,
        image: fileStorage.getPublicUrl(p.image),
        wallet: {
          amount: moneyToNumber(walletAmount),
        },
        children: p.children.map(({ student: s }) => ({
          id: s.id,
          name: s.name,
          studentCode: s.studentCode,
          walletBalance: moneyToNumber(s.walletBalance ?? 0),
          organizationName: s.organization?.name ?? null,
          organizationNameAr: s.organization?.nameAr ?? null,
        })),
        subscription: p.subscriptions[0] ? formatAdminSubscription(p.subscriptions[0]) : null,
      };
    });

    return buildPaginatedResult(items, total, page, limit);
  },
};
