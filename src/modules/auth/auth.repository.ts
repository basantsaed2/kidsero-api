import { TokenPanel } from "@prisma/client";
import { organizationBrandSelect } from "../organizations/organization-brand";
import { prisma } from "../../prisma/client";

export const authRepository = {
  findSuperAdminByEmail(email: string) {
    return prisma.admin.findFirst({
      where: { email, organizationId: null },
      include: {
        role: {
          include: { permissions: true },
        },
      },
    });
  },

  findOrganizationByEmail(email: string) {
    return prisma.organization.findUnique({
      where: { email },
      include: { orgType: { select: { code: true } } },
    });
  },

  findOrgAdminByEmail(email: string) {
    return prisma.admin.findFirst({
      where: { email, organizationId: { not: null } },
      include: {
        organization: { select: { id: true, status: true, orgType: { select: { code: true } } } },
        role: {
          include: { permissions: true },
        },
      },
    });
  },

  findDriverByPhone(phone: string) {
    return prisma.driver.findUnique({
      where: { phone },
      include: {
        organization: { select: { id: true, status: true } },
      },
    });
  },

  findParentByPhone(phone: string) {
    return prisma.parent.findUnique({ where: { phone } });
  },

  /** Financial department app login (contract v1.3 §8.1). */
  findFinancialDepartmentByPhone(phone: string) {
    return prisma.financialDepartment.findUnique({
      where: { phone },
      include: { organization: { select: { ...organizationBrandSelect, status: true } } },
    });
  },

  revokeToken(jti: string, panel: TokenPanel, expiresAt: Date) {
    return prisma.revokedToken.upsert({
      where: { jti },
      update: {},
      create: { jti, panel, expiresAt },
    });
  },

  cleanupExpiredRevokedTokens() {
    return prisma.revokedToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
  },
};
