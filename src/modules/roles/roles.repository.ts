import { PrismaClient } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";
import { CreateRoleInput, UpdateRoleInput } from "./roles.schema";

function getDb(organizationId: string | null): PrismaClient {
  return (organizationId ? forTenant(organizationId) : prisma) as unknown as PrismaClient;
}

export const rolesRepository = {
  async findMany(
    organizationId: string | null,
    opts: { skip: number; take: number; search?: string | undefined }
  ) {
    const db = getDb(organizationId);
    const where: Record<string, unknown> = organizationId === null ? { organizationId: null } : {};

    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.role.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: { permissions: true },
      }),
      db.role.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string | null, id: string) {
    const db = getDb(organizationId);
    return db.role.findFirst({
      where: organizationId === null ? { id, organizationId: null } : { id },
      include: { permissions: true },
    });
  },

  findByName(organizationId: string | null, name: string) {
    const db = getDb(organizationId);
    return db.role.findFirst({
      where: organizationId === null ? { name, organizationId: null } : { name },
    });
  },

  async create(organizationId: string | null, data: CreateRoleInput) {
    const db = getDb(organizationId);
    return db.role.create({
      data: {
        organizationId,
        name: data.name,
        nameAr: data.nameAr ?? null,
        permissions: {
          create: data.permissions.map((p) => ({
            resource: p.name,
            actions: p.actions,
          })),
        },
      },
      include: { permissions: true },
    });
  },

  async update(organizationId: string | null, id: string, data: UpdateRoleInput) {
    const db = getDb(organizationId);

    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.nameAr !== undefined) updateData.nameAr = data.nameAr;

    if (data.permissions !== undefined) {
      await db.rolePermission.deleteMany({ where: { roleId: id } });
      updateData.permissions = {
        create: data.permissions.map((p) => ({
          resource: p.name,
          actions: p.actions,
        })),
      };
    }

    return db.role.update({
      where: { id },
      data: updateData,
      include: { permissions: true },
    });
  },

  countAssignedAdmins(organizationId: string | null, roleId: string) {
    const db = getDb(organizationId);
    return db.admin.count({
      where: organizationId === null ? { roleId, organizationId: null } : { roleId },
    });
  },

  delete(organizationId: string | null, id: string) {
    const db = getDb(organizationId);
    return db.role.delete({
      where: { id },
    });
  },
};
