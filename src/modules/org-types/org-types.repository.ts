import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { CreateOrgTypeInput, UpdateOrgTypeInput } from "./org-types.schema";

export const orgTypesRepository = {
  async findMany(opts: { skip: number; take: number; search?: string | undefined }) {
    const where: Record<string, unknown> = {};
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.organizationType.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        select: { id: true, code: true, name: true, nameAr: true },
      }),
      prisma.organizationType.count({ where }),
    ]);

    return { items, total };
  },

  findById(id: string) {
    return prisma.organizationType.findUnique({
      where: { id },
      select: { id: true, code: true, name: true, nameAr: true },
    });
  },

  create(data: CreateOrgTypeInput) {
    return prisma.organizationType.create({
      data,
      select: { id: true, code: true, name: true, nameAr: true },
    });
  },

  update(id: string, data: UpdateOrgTypeInput) {
    return prisma.organizationType.update({
      where: { id },
      data: pickDefined(data) as Parameters<typeof prisma.organizationType.update>[0]["data"],
      select: { id: true, code: true, name: true, nameAr: true },
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const orgs = await prisma.organization.count({ where: { orgTypeId: id } });
    return orgs > 0;
  },

  delete(id: string) {
    return prisma.organizationType.delete({ where: { id } });
  },
};
