import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { CreatePlanInput, UpdatePlanInput } from "./plans.schema";

export const plansRepository = {
  async findMany(opts: { skip: number; take: number; search?: string | undefined }) {
    const where: Record<string, unknown> = {};
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.plan.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
      }),
      prisma.plan.count({ where }),
    ]);

    return { items, total };
  },

  findById(id: string) {
    return prisma.plan.findUnique({ where: { id } });
  },

  create(data: CreatePlanInput) {
    return prisma.plan.create({ data });
  },

  update(id: string, data: UpdatePlanInput) {
    return prisma.plan.update({
      where: { id },
      data: pickDefined(data) as Parameters<typeof prisma.plan.update>[0]["data"],
    });
  },

  /** Contract v1.4 §10: id, name, nameAr only (no price, features or limits), unpaginated. */
  findForSelect() {
    return prisma.plan.findMany({
      select: { id: true, name: true, nameAr: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const orgs = await prisma.organization.count({ where: { planId: id } });
    return orgs > 0;
  },

  delete(id: string) {
    return prisma.plan.delete({ where: { id } });
  },
};
