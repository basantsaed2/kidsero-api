import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

/**
 * Self-service reads and writes of the organization panel. Every query is
 * scoped by the token's organizationId (and, for a sub-admin, its own id);
 * ids never come from the request body.
 */

const adminSelect = {
  id: true,
  name: true,
  email: true,
  password: true,
  roleId: true,
  role: { select: { name: true, nameAr: true } },
} satisfies Prisma.AdminSelect;

export const orgAccountRepository = {
  /** The owner's own login row (the organization). */
  findOwner(organizationId: string) {
    return prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, email: true, password: true, logo: true },
    });
  },

  updateOwner(organizationId: string, data: Prisma.OrganizationUncheckedUpdateInput) {
    return prisma.organization.update({
      where: { id: organizationId },
      data,
      select: { id: true, name: true, email: true },
    });
  },

  /** A sub-admin of THIS organization only. */
  findAdmin(organizationId: string, adminId: string) {
    return prisma.admin.findFirst({ where: { id: adminId, organizationId }, select: adminSelect });
  },

  /** Conditional on the organization too, so another organization's admin is never written. */
  async updateAdmin(organizationId: string, adminId: string, data: { name?: string; email?: string; password?: string }) {
    const res = await prisma.admin.updateMany({ where: { id: adminId, organizationId }, data });
    if (res.count === 0) return null;
    return prisma.admin.findFirst({ where: { id: adminId, organizationId }, select: adminSelect });
  },

  /** Emails are unique across organizations AND admins (both are login identities). */
  async emailTaken(email: string, self: { organizationId?: string; adminId?: string }): Promise<boolean> {
    const [org, admin] = await Promise.all([
      prisma.organization.findUnique({ where: { email }, select: { id: true } }),
      prisma.admin.findUnique({ where: { email }, select: { id: true } }),
    ]);
    if (org && org.id !== self.organizationId) return true;
    if (admin && admin.id !== self.adminId) return true;
    return false;
  },
};
