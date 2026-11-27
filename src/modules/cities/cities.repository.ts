import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { CreateCityInput, UpdateCityInput } from "./cities.schema";

export const citiesRepository = {
  async findMany(opts: {
    skip: number;
    take: number;
    search?: string | undefined;
    countryId?: string | undefined;
  }) {
    const where: Record<string, unknown> = {};
    if (opts.countryId) {
      where.countryId = opts.countryId;
    }
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.city.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: {
          country: { select: { name: true, nameAr: true } },
        },
      }),
      prisma.city.count({ where }),
    ]);

    return { items, total };
  },

  findById(id: string) {
    return prisma.city.findUnique({
      where: { id },
      include: {
        country: { select: { name: true, nameAr: true } },
      },
    });
  },

  countryExists(countryId: string) {
    return prisma.country.findUnique({
      where: { id: countryId },
      select: { id: true },
    });
  },

  create(data: CreateCityInput) {
    return prisma.city.create({
      data,
      include: {
        country: { select: { name: true, nameAr: true } },
      },
    });
  },

  update(id: string, data: UpdateCityInput) {
    return prisma.city.update({
      where: { id },
      data: pickDefined(data) as Parameters<typeof prisma.city.update>[0]["data"],
      include: {
        country: { select: { name: true, nameAr: true } },
      },
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const [zones, orgs] = await Promise.all([
      prisma.zone.count({ where: { cityId: id } }),
      prisma.organization.count({ where: { cityId: id } }),
    ]);
    return zones > 0 || orgs > 0;
  },

  delete(id: string) {
    return prisma.city.delete({ where: { id } });
  },
};
