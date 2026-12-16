import { EntityStatus, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { schoolOrganizationWhere } from "../aboneh/aboneh-membership";

const orgInclude = {
  city: { select: { name: true, nameAr: true } },
  country: { select: { name: true, nameAr: true } },
  orgType: { select: { name: true, nameAr: true, code: true } },
  plan: { select: { name: true, nameAr: true } },
} satisfies Prisma.OrganizationInclude;

export const organizationsRepository = {
  async findMany(opts: {
    skip: number;
    take: number;
    search?: string | undefined;
    status?: EntityStatus | undefined;
    cityId?: string | undefined;
    orgTypeId?: string | undefined;
  }) {
    // Contract v1.7 §19: Aboneh organizations are on /aboneh only.
    const where: Record<string, unknown> = { ...schoolOrganizationWhere };
    if (opts.status) where.status = opts.status;
    if (opts.cityId) where.cityId = opts.cityId;
    if (opts.orgTypeId) where.orgTypeId = opts.orgTypeId;
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
        { email: { contains: opts.search } },
        { phone: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.organization.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: orgInclude,
      }),
      prisma.organization.count({ where }),
    ]);

    return { items, total };
  },

  findById(id: string) {
    return prisma.organization.findUnique({
      where: { id },
      include: orgInclude,
    });
  },

  findGlobalSettings() {
    return prisma.settings.findFirst({
      select: { cuttingDate: true, dueDuration: true, collectDate: true },
    });
  },

  async findEmailConflict(email: string, excludeOrgId?: string): Promise<boolean> {
    const [existingOrg, existingAdmin] = await Promise.all([
      prisma.organization.findUnique({ where: { email }, select: { id: true } }),
      prisma.admin.findUnique({ where: { email }, select: { id: true } }),
    ]);

    if (existingAdmin) return true;
    if (existingOrg && existingOrg.id !== excludeOrgId) return true;
    return false;
  },

  findCityWithCountry(cityId: string) {
    return prisma.city.findUnique({
      where: { id: cityId },
      select: { id: true, countryId: true },
    });
  },

  orgTypeExists(orgTypeId: string) {
    return prisma.organizationType.findUnique({
      where: { id: orgTypeId },
      select: { id: true, code: true },
    });
  },

  planExists(planId: string) {
    return prisma.plan.findUnique({
      where: { id: planId },
      select: { id: true },
    });
  },

  create(data: Prisma.OrganizationUncheckedCreateInput) {
    return prisma.organization.create({
      data,
      include: orgInclude,
    });
  },

  update(id: string, data: Prisma.OrganizationUncheckedUpdateInput) {
    return prisma.organization.update({
      where: { id },
      data,
      include: orgInclude,
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const [vehicles, drivers, students, trips, invoices, admins, departments] = await Promise.all([
      prisma.vehicle.count({ where: { organizationId: id } }),
      prisma.driver.count({ where: { organizationId: id } }),
      prisma.student.count({ where: { organizationId: id } }),
      prisma.trip.count({ where: { organizationId: id } }),
      prisma.invoice.count({ where: { organizationId: id } }),
      prisma.admin.count({ where: { organizationId: id } }),
      // Contract v1.3 Phase 3: a department holds money and history.
      prisma.financialDepartment.count({ where: { organizationId: id } }),
    ]);
    return (
      vehicles > 0 || drivers > 0 || students > 0 || trips > 0 || invoices > 0 || admins > 0 || departments > 0
    );
  },

  delete(id: string) {
    return prisma.organization.delete({ where: { id } });
  },
};
