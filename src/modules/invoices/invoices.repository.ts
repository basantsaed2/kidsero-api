import { prisma, forTenant } from "../../prisma/client";

export const invoicesRepository = {
  findManyForOrg(
    organizationId: string,
    opts: { startDate?: string | undefined; endDate?: string | undefined }
  ) {
    const where: Record<string, unknown> = {};
    if (opts.startDate) where.startDate = { gte: opts.startDate };
    if (opts.endDate) where.endDate = { lte: opts.endDate };

    return forTenant(organizationId).invoice.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        organization: { select: { name: true, nameAr: true } },
      },
    });
  },

  findOrgWithPlan(organizationId: string) {
    return prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        plan: true,
      },
    });
  },

  async countOrgBillables(organizationId: string) {
    const db = forTenant(organizationId);
    const [studentCount, vehicleCount] = await Promise.all([
      db.student.count(),
      db.vehicle.count(),
    ]);
    return { studentCount, vehicleCount };
  },

  async findLatestInvoiceNum(prefix: string): Promise<string | null> {
    const latest = await prisma.invoice.findFirst({
      where: { invoiceNum: { startsWith: prefix } },
      orderBy: { invoiceNum: "desc" },
      select: { invoiceNum: true },
    });
    return latest?.invoiceNum ?? null;
  },

  create(
    organizationId: string,
    data: {
      invoiceNum: string;
      startDate: string;
      endDate: string;
      totalStudents: number;
      totalVehicles: number;
      pricePerStudent: number;
      pricePerVehicle: number;
      freeStudentLimit: number;
      freeVehicleLimit: number;
      cash: number;
      remainingCash: number;
      note: string | null;
    }
  ) {
    return forTenant(organizationId).invoice.create({
      data: {
        ...data,
        organizationId,
        paidStatus: "unpaid",
      },
      include: {
        organization: { select: { name: true, nameAr: true } },
      },
    });
  },
};
