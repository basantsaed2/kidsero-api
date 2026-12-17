import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { organizationBrandSelect } from "../organizations/organization-brand";

export const financialProfileInclude = {
  organization: { select: organizationBrandSelect },
} satisfies Prisma.FinancialDepartmentInclude;

export const financialAppRepository = {
  findProfile(departmentId: string) {
    return prisma.financialDepartment.findUnique({ where: { id: departmentId }, include: financialProfileInclude });
  },

  findByPhone(phone: string) {
    return prisma.financialDepartment.findUnique({ where: { phone }, select: { id: true } });
  },

  /** isOutsource, balances and organizationId are never written from here. */
  updateProfile(departmentId: string, data: { name?: string; nameAr?: string; phone?: string; password?: string; logo?: string }) {
    return prisma.financialDepartment.update({ where: { id: departmentId }, data, include: financialProfileInclude });
  },
};
