import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { CreateCountryInput, UpdateCountryInput } from "./countries.schema";

export const countriesRepository = {
  async findMany(opts: { skip: number; take: number; search?: string | undefined }) {
    const where: Record<string, unknown> = {};
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.country.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        select: { id: true, name: true, nameAr: true },
      }),
      prisma.country.count({ where }),
    ]);

    return { items, total };
  },

  findById(id: string) {
    return prisma.country.findUnique({
      where: { id },
      select: { id: true, name: true, nameAr: true },
    });
  },

  create(data: CreateCountryInput) {
    return prisma.country.create({
      data,
      select: { id: true, name: true, nameAr: true },
    });
  },

  update(id: string, data: UpdateCountryInput) {
    return prisma.country.update({
      where: { id },
      data: pickDefined(data) as Parameters<typeof prisma.country.update>[0]["data"],
      select: { id: true, name: true, nameAr: true },
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const [cities, orgs] = await Promise.all([
      prisma.city.count({ where: { countryId: id } }),
      prisma.organization.count({ where: { countryId: id } }),
    ]);
    return cities > 0 || orgs > 0;
  },

  delete(id: string) {
    return prisma.country.delete({ where: { id } });
  },
};
