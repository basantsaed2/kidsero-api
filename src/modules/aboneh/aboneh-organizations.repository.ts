import { Prisma } from "@prisma/client";
import { ABONEH_ORG_TYPE_CODE } from "../../config/constants";
import { prisma } from "../../prisma/client";

const include = {
  city: { select: { name: true, nameAr: true } },
  country: { select: { name: true, nameAr: true } },
} satisfies Prisma.OrganizationInclude;

export type AbonehRow = Prisma.OrganizationGetPayload<{ include: typeof include }>;

const isAboneh = { orgType: { code: ABONEH_ORG_TYPE_CODE } } satisfies Prisma.OrganizationWhereInput;

export const abonehOrganizationsRepository = {
  async findMany(filter: Prisma.OrganizationWhereInput, skip: number, take: number) {
    const where = { AND: [isAboneh, filter] };
    const [items, total] = await Promise.all([
      prisma.organization.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, include }),
      prisma.organization.count({ where }),
    ]);
    return { items, total };
  },

  findById(id: string) {
    return prisma.organization.findFirst({ where: { id, ...isAboneh }, include });
  },

  /** The built-in type is created by the migration; created here if it is missing. */
  async abonehTypeId(): Promise<string> {
    const row = await prisma.organizationType.upsert({
      where: { code: ABONEH_ORG_TYPE_CODE },
      update: {},
      create: { code: ABONEH_ORG_TYPE_CODE, name: "Aboneh", nameAr: "أبونيه" },
      select: { id: true },
    });
    return row.id;
  },

  create(data: Prisma.OrganizationUncheckedCreateInput) {
    return prisma.organization.create({ data, include });
  },

  update(id: string, data: Prisma.OrganizationUncheckedUpdateInput) {
    return prisma.organization.update({ where: { id }, data, include });
  },

  /** §19: 409 with drivers, vehicles, or an accepted subscription. */
  async isInUse(id: string): Promise<boolean> {
    const [drivers, vehicles, subscriptions] = await Promise.all([
      prisma.driver.count({ where: { organizationId: id } }),
      prisma.vehicle.count({ where: { organizationId: id } }),
      prisma.abonehSubscription.count({ where: { organizationId: id, status: "accepted" } }),
    ]);
    return drivers > 0 || vehicles > 0 || subscriptions > 0;
  },

  /** Routes, pickup points and admins first: other rows restrict their cascade. */
  async delete(id: string): Promise<void> {
    await prisma.$transaction([
      prisma.route.deleteMany({ where: { organizationId: id } }),
      prisma.pickupPoint.deleteMany({ where: { organizationId: id } }),
      prisma.admin.deleteMany({ where: { organizationId: id } }),
      prisma.organization.delete({ where: { id } }),
    ]);
  },
};
