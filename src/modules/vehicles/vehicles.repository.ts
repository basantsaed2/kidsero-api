import { Prisma } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

const vehicleInclude = {
  vehicleType: { select: { name: true, nameAr: true } },
} satisfies Prisma.VehicleInclude;

export const vehiclesRepository = {
  async findMany(
    organizationId: string,
    opts: {
      skip: number;
      take: number;
      search?: string | undefined;
      vehicleTypeId?: string | undefined;
    }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = {};
    if (opts.vehicleTypeId) where.vehicleTypeId = opts.vehicleTypeId;
    if (opts.search) {
      where.OR = [
        { busNum: { contains: opts.search } },
        { plateNum: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.vehicle.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: vehicleInclude,
      }),
      db.vehicle.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string, id: string) {
    return forTenant(organizationId).vehicle.findFirst({
      where: { id },
      include: vehicleInclude,
    });
  },

  findDuplicate(organizationId: string, plateNum: string, busNum: string, excludeId?: string) {
    return forTenant(organizationId).vehicle.findFirst({
      where: {
        OR: [{ plateNum }, { busNum }],
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { id: true, plateNum: true, busNum: true },
    });
  },

  findActiveVehicleType(vehicleTypeId: string) {
    return prisma.vehicleType.findFirst({
      where: { id: vehicleTypeId, status: "active" },
      select: { id: true },
    });
  },

  create(
    organizationId: string,
    data: {
      busNum: string;
      plateNum: string;
      maxSeats: number;
      licenseImage: string | null;
      licenseExpiryDate: string;
      vehicleTypeId: string;
      busImage: string | null;
    }
  ) {
    return forTenant(organizationId).vehicle.create({
      data: { ...data, organizationId },
      include: vehicleInclude,
    });
  },

  update(
    organizationId: string,
    id: string,
    data: {
      busNum?: string;
      plateNum?: string;
      maxSeats?: number;
      licenseImage?: string;
      licenseExpiryDate?: string;
      vehicleTypeId?: string;
      busImage?: string | null;
    }
  ) {
    return forTenant(organizationId).vehicle.update({
      where: { id },
      data,
      include: vehicleInclude,
    });
  },

  async isInUse(organizationId: string, id: string): Promise<boolean> {
    const [trips, subscriptions] = await Promise.all([
      forTenant(organizationId).trip.count({ where: { vehicleId: id } }),
      // Contract v1.7: an accepted ride offer uses the vehicle without a trip.
      prisma.abonehSubscription.count({ where: { organizationId, vehicleId: id, status: "accepted" } }),
    ]);
    return trips > 0 || subscriptions > 0;
  },

  delete(organizationId: string, id: string) {
    return forTenant(organizationId).vehicle.delete({ where: { id } });
  },
};
