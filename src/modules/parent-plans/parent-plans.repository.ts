import { EntityStatus, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { toDecimal } from "../../core/utils/money";
import { CreateParentPlanInput, UpdateParentPlanInput } from "./parent-plans.schema";

/** Parent plans are platform-wide (super admin): no tenant scope. */
export const parentPlansRepository = {
  async findMany(opts: { skip: number; take: number; search?: string | undefined; status?: EntityStatus | undefined }) {
    const where: Prisma.ParentPlanWhereInput = {};
    if (opts.search) {
      where.OR = [{ name: { contains: opts.search } }, { nameAr: { contains: opts.search } }];
    }
    if (opts.status) where.status = opts.status;

    const [items, total] = await Promise.all([
      prisma.parentPlan.findMany({ where, skip: opts.skip, take: opts.take, orderBy: { createdAt: "desc" } }),
      prisma.parentPlan.count({ where }),
    ]);
    return { items, total };
  },

  findActive() {
    return prisma.parentPlan.findMany({ where: { status: "active" }, orderBy: { price: "asc" } });
  },

  findById(id: string) {
    return prisma.parentPlan.findUnique({ where: { id } });
  },

  create(data: CreateParentPlanInput) {
    return prisma.parentPlan.create({ data: { ...data, price: toDecimal(data.price) } });
  },

  update(id: string, data: UpdateParentPlanInput) {
    const { price, ...rest } = data;
    return prisma.parentPlan.update({
      where: { id },
      data: {
        ...(pickDefined(rest) as Prisma.ParentPlanUpdateInput),
        ...(price !== undefined ? { price: toDecimal(price) } : {}),
      },
    });
  },

  /** True when any parent has an active subscription (status active, today <= endDate) on this plan. */
  async hasActiveSubscription(id: string, today: string): Promise<boolean> {
    const n = await prisma.parentSubscription.count({
      where: { parentPlanId: id, status: "active", endDate: { gte: today } },
    });
    return n > 0;
  },

  delete(id: string) {
    return prisma.parentPlan.delete({ where: { id } });
  },
};
