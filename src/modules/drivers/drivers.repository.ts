import { DriverType } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

export const driversRepository = {
  async findMany(
    organizationId: string,
    type: DriverType,
    opts: { skip: number; take: number; search?: string | undefined }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = { type };
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { phone: { contains: opts.search } },
        { nationalId: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.driver.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
      }),
      db.driver.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string, type: DriverType, id: string) {
    return forTenant(organizationId).driver.findFirst({
      where: { id, type },
    });
  },

  findByPhoneGlobal(phone: string) {
    return prisma.driver.findUnique({
      where: { phone },
      select: { id: true },
    });
  },

  create(
    organizationId: string,
    data: {
      type: DriverType;
      name: string;
      phone: string;
      password: string;
      nationalId: string;
      licenseExpiryDate: string | null;
      licenseImage: string | null;
      driverImage: string | null;
      nationalIdImage: string | null;
    }
  ) {
    return forTenant(organizationId).driver.create({
      data: { ...data, organizationId },
    });
  },

  update(
    organizationId: string,
    id: string,
    data: {
      name?: string;
      phone?: string;
      password?: string;
      nationalId?: string;
      licenseExpiryDate?: string | null;
      licenseImage?: string | null;
      driverImage?: string | null;
      nationalIdImage?: string | null;
    }
  ) {
    return forTenant(organizationId).driver.update({
      where: { id },
      data,
    });
  },

  async isInUse(organizationId: string, id: string): Promise<boolean> {
    const db = forTenant(organizationId);
    // Contract v1.7: an accepted ride offer or recorded revenue also keeps the driver.
    const [trips, runs, subscriptions, revenue] = await Promise.all([
      db.trip.count({
        where: { OR: [{ driverId: id }, { coordinatorId: id }] },
      }),
      db.tripRun.count({
        where: { OR: [{ driverId: id }, { coordinatorId: id }] },
      }),
      prisma.abonehSubscription.count({ where: { organizationId, driverId: id, status: "accepted" } }),
      prisma.driverWalletTransaction.count({ where: { driverId: id, driver: { organizationId } } }),
    ]);
    return trips > 0 || runs > 0 || subscriptions > 0 || revenue > 0;
  },

  delete(organizationId: string, id: string) {
    return forTenant(organizationId).driver.delete({ where: { id } });
  },
};
