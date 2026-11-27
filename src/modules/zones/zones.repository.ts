import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

export const zonesRepository = {
  async findMany(opts: {
    skip: number;
    take: number;
    search?: string | undefined;
    cityId?: string | undefined;
  }) {
    const where: Record<string, unknown> = {};
    if (opts.cityId) {
      where.cityId = opts.cityId;
    }
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.zone.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: {
          city: { select: { name: true, nameAr: true } },
        },
      }),
      prisma.zone.count({ where }),
    ]);

    return { items, total };
  },

  findById(id: string) {
    return prisma.zone.findUnique({
      where: { id },
      include: {
        city: { select: { name: true, nameAr: true } },
      },
    });
  },

  findOrgCityId(organizationId: string) {
    return prisma.organization.findUnique({
      where: { id: organizationId },
      select: { cityId: true },
    });
  },

  cityExists(cityId: string) {
    return prisma.city.findUnique({
      where: { id: cityId },
      select: { id: true },
    });
  },

  create(data: {
    name: string;
    nameAr: string;
    cityId: string;
    zoneType: "circle" | "polygon";
    centerOfCoverageArea: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
    coverageAreaRadius: number | null;
    points: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  }) {
    return prisma.zone.create({
      data,
      include: {
        city: { select: { name: true, nameAr: true } },
      },
    });
  },

  update(
    id: string,
    data: {
      name?: string;
      nameAr?: string;
      cityId?: string;
      zoneType?: "circle" | "polygon";
      centerOfCoverageArea?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
      coverageAreaRadius?: number | null;
      points?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
    }
  ) {
    return prisma.zone.update({
      where: { id },
      data,
      include: {
        city: { select: { name: true, nameAr: true } },
      },
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const [students, pickupPoints] = await Promise.all([
      prisma.student.count({ where: { zoneId: id } }),
      prisma.pickupPoint.count({ where: { zoneId: id } }),
    ]);
    return students > 0 || pickupPoints > 0;
  },

  delete(id: string) {
    return prisma.zone.delete({ where: { id } });
  },
};
