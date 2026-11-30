import { PrismaClient } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

function getDb(organizationId: string | null): PrismaClient {
  return (organizationId ? forTenant(organizationId) : prisma) as unknown as PrismaClient;
}

export const adminsRepository = {
  async findMany(
    organizationId: string | null,
    opts: { skip: number; take: number; search?: string | undefined }
  ) {
    const db = getDb(organizationId);
    const where: Record<string, unknown> = organizationId === null ? { organizationId: null } : {};

    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { email: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.admin.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: {
          role: { select: { id: true, name: true, nameAr: true } },
        },
      }),
      db.admin.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string | null, id: string) {
    const db = getDb(organizationId);
    return db.admin.findFirst({
      where: organizationId === null ? { id, organizationId: null } : { id },
      include: {
        role: { select: { id: true, name: true, nameAr: true } },
      },
    });
  },

  findRoleInScope(organizationId: string | null, roleId: string) {
    const db = getDb(organizationId);
    return db.role.findFirst({
      where: organizationId === null ? { id: roleId, organizationId: null } : { id: roleId },
      select: { id: true },
    });
  },

  async findEmailConflict(email: string, excludeAdminId?: string) {
    const [existingAdmin, existingOrg] = await Promise.all([
      prisma.admin.findUnique({ where: { email }, select: { id: true } }),
      prisma.organization.findUnique({ where: { email }, select: { id: true } }),
    ]);

    if (existingOrg) return true;
    if (existingAdmin && existingAdmin.id !== excludeAdminId) return true;
    return false;
  },

  create(
    organizationId: string | null,
    data: { name: string; email: string; password: string; roleId: string }
  ) {
    const db = getDb(organizationId);
    return db.admin.create({
      data: {
        organizationId,
        name: data.name,
        email: data.email,
        password: data.password,
        roleId: data.roleId,
      },
      include: {
        role: { select: { id: true, name: true, nameAr: true } },
      },
    });
  },

  update(
    organizationId: string | null,
    id: string,
    data: { name?: string; email?: string; password?: string; roleId?: string }
  ) {
    const db = getDb(organizationId);
    return db.admin.update({
      where: { id },
      data,
      include: {
        role: { select: { id: true, name: true, nameAr: true } },
      },
    });
  },

  countByScope(organizationId: string | null) {
    const db = getDb(organizationId);
    return db.admin.count({
      where: organizationId === null ? { organizationId: null } : {},
    });
  },

  delete(organizationId: string | null, id: string) {
    const db = getDb(organizationId);
    return db.admin.delete({
      where: { id },
    });
  },
};
