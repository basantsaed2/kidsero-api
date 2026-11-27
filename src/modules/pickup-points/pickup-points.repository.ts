import { Prisma } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

const pickupPointInclude = {
  zone: { select: { name: true, nameAr: true } },
} satisfies Prisma.PickupPointInclude;

export const pickupPointsRepository = {
  async findMany(
    organizationId: string,
    opts: {
      skip: number;
      take: number;
      search?: string | undefined;
      zoneId?: string | undefined;
    }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = {};
    if (opts.zoneId) where.zoneId = opts.zoneId;
    if (opts.search) {
      where.OR = [
        { pickupPointName: { contains: opts.search } },
        { pickupPointNameAr: { contains: opts.search } },
        { address: { contains: opts.search } },
        { addressAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.pickupPoint.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: pickupPointInclude,
      }),
      db.pickupPoint.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string, id: string) {
    return forTenant(organizationId).pickupPoint.findFirst({
      where: { id },
      include: pickupPointInclude,
    });
  },

  async findZoneInOrgCity(organizationId: string, zoneId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { cityId: true },
    });
    if (!org) return null;

    return prisma.zone.findFirst({
      where: { id: zoneId, cityId: org.cityId },
      select: { id: true },
    });
  },

  create(
    organizationId: string,
    data: {
      pickupPointName: string;
      pickupPointNameAr: string | null;
      address: string;
      addressAr: string | null;
      lat: number;
      lng: number;
      zoneId: string;
    }
  ) {
    return forTenant(organizationId).pickupPoint.create({
      data: { ...data, organizationId },
      include: pickupPointInclude,
    });
  },

  update(
    organizationId: string,
    id: string,
    data: {
      pickupPointName?: string;
      pickupPointNameAr?: string | null;
      address?: string;
      addressAr?: string | null;
      lat?: number;
      lng?: number;
      zoneId?: string;
    }
  ) {
    return forTenant(organizationId).pickupPoint.update({
      where: { id },
      data,
      include: pickupPointInclude,
    });
  },

  async isInUse(organizationId: string, id: string): Promise<boolean> {
    const count = await forTenant(organizationId).routePickupPoint.count({
      where: { pickupPointId: id, route: { organizationId } },
    });
    return count > 0;
  },

  delete(organizationId: string, id: string) {
    return forTenant(organizationId).pickupPoint.delete({ where: { id } });
  },
};
