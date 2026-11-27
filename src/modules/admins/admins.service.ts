import bcrypt from "bcryptjs";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { adminsRepository } from "./admins.repository";
import { CreateAdminInput, UpdateAdminInput } from "./admins.schema";

function formatAdmin(admin: {
  id: string;
  name: string;
  email: string;
  roleId: string;
  role: { name: string; nameAr: string | null };
}) {
  return {
    id: admin.id,
    name: admin.name,
    email: admin.email,
    roleId: admin.roleId,
    roleName: admin.role.name,
    roleNameAr: admin.role.nameAr ?? null,
  };
}

export const adminsService = {
  async list(organizationId: string | null, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await adminsRepository.findMany(organizationId, {
      skip,
      take: limit,
      search,
    });

    return buildPaginatedResult(items.map(formatAdmin), total, page, limit);
  },

  async getById(organizationId: string | null, id: string) {
    const admin = await adminsRepository.findById(organizationId, id);
    if (!admin) {
      throw new NotFoundError("Admin not found");
    }
    return formatAdmin(admin);
  },

  async create(organizationId: string | null, input: CreateAdminInput) {
    const emailTaken = await adminsRepository.findEmailConflict(input.email);
    if (emailTaken) {
      throw new ConflictError("Email already exists", [
        { field: "email", message: "Email already exists" },
      ]);
    }

    const role = await adminsRepository.findRoleInScope(organizationId, input.roleId);
    if (!role) {
      throw new BadRequestError("Validation failed", [
        { field: "roleId", message: "Role not found in this scope" },
      ]);
    }

    const hashedPassword = await bcrypt.hash(input.password, 10);
    const created = await adminsRepository.create(organizationId, {
      name: input.name,
      email: input.email,
      password: hashedPassword,
      roleId: input.roleId,
    });

    return formatAdmin(created);
  },

  async update(organizationId: string | null, id: string, input: UpdateAdminInput) {
    const existing = await adminsRepository.findById(organizationId, id);
    if (!existing) {
      throw new NotFoundError("Admin not found");
    }

    if (input.email !== undefined && input.email !== existing.email) {
      const emailTaken = await adminsRepository.findEmailConflict(input.email, id);
      if (emailTaken) {
        throw new ConflictError("Email already exists", [
          { field: "email", message: "Email already exists" },
        ]);
      }
    }

    if (input.roleId !== undefined) {
      const role = await adminsRepository.findRoleInScope(organizationId, input.roleId);
      if (!role) {
        throw new BadRequestError("Validation failed", [
          { field: "roleId", message: "Role not found in this scope" },
        ]);
      }
    }

    const updateData: { name?: string; email?: string; password?: string; roleId?: string } = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.email !== undefined) updateData.email = input.email;
    if (input.roleId !== undefined) updateData.roleId = input.roleId;
    if (input.password !== undefined) {
      updateData.password = await bcrypt.hash(input.password, 10);
    }

    const updated = await adminsRepository.update(organizationId, id, updateData);
    return formatAdmin(updated);
  },

  async remove(organizationId: string | null, id: string, currentAdminId?: string) {
    if (currentAdminId && currentAdminId === id) {
      throw new ConflictError("You cannot delete your own account");
    }

    const existing = await adminsRepository.findById(organizationId, id);
    if (!existing) {
      throw new NotFoundError("Admin not found");
    }

    if (organizationId === null) {
      const superAdminCount = await adminsRepository.countByScope(null);
      if (superAdminCount <= 1) {
        throw new ConflictError("Cannot delete the last remaining super admin");
      }
    }

    await adminsRepository.delete(organizationId, id);
    return {};
  },
};
