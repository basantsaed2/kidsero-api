import {
  ABONEH_PERMISSIONS,
  ORGANIZATION_PERMISSIONS,
  PermissionAction,
  PermissionDefinition,
  SUPERADMIN_PERMISSIONS,
} from "../../config/constants";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { rolesRepository } from "./roles.repository";
import { CreateRoleInput, RolePermissionInput, UpdateRoleInput } from "./roles.schema";

function getAllowedPermissions(organizationId: string | null, aboneh = false): readonly PermissionDefinition[] {
  if (organizationId === null) return SUPERADMIN_PERMISSIONS;
  return aboneh ? ABONEH_PERMISSIONS : ORGANIZATION_PERMISSIONS;
}

function validatePermissionsForScope(
  organizationId: string | null,
  permissions: RolePermissionInput[],
  aboneh: boolean
) {
  const allowed = getAllowedPermissions(organizationId, aboneh);
  const allowedMap = new Map<string, readonly PermissionAction[]>(
    allowed.map((p) => [p.name, p.actions])
  );

  for (const item of permissions) {
    const allowedActions = allowedMap.get(item.name);
    if (!allowedActions) {
      throw new BadRequestError("Validation failed", [
        {
          field: "permissions",
          message: `Permission '${item.name}' is not allowed for this scope`,
        },
      ]);
    }
    for (const action of item.actions) {
      if (!allowedActions.includes(action)) {
        throw new BadRequestError("Validation failed", [
          {
            field: "permissions",
            message: `Action '${action}' is not allowed for permission '${item.name}'`,
          },
        ]);
      }
    }
  }
}

function formatRole(role: {
  id: string;
  name: string;
  nameAr: string | null;
  permissions: Array<{ resource: string; actions: unknown }>;
}) {
  return {
    id: role.id,
    name: role.name,
    nameAr: role.nameAr ?? null,
    permissions: role.permissions.map((p) => ({
      name: p.resource,
      actions: Array.isArray(p.actions) ? (p.actions as PermissionAction[]) : [],
    })),
  };
}

export const rolesService = {
  getAssignablePermissions(organizationId: string | null, aboneh = false) {
    return getAllowedPermissions(organizationId, aboneh).map((p) => ({
      name: p.name,
      nameAr: p.nameAr,
      actions: [...p.actions],
    }));
  },

  async list(organizationId: string | null, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await rolesRepository.findMany(organizationId, {
      skip,
      take: limit,
      search,
    });

    return buildPaginatedResult(items.map(formatRole), total, page, limit);
  },

  async getById(organizationId: string | null, id: string) {
    const role = await rolesRepository.findById(organizationId, id);
    if (!role) {
      throw new NotFoundError("Role not found");
    }
    return formatRole(role);
  },

  async create(organizationId: string | null, input: CreateRoleInput, aboneh = false) {
    validatePermissionsForScope(organizationId, input.permissions, aboneh);

    const existing = await rolesRepository.findByName(organizationId, input.name);
    if (existing) {
      throw new ConflictError("Role already exists", [
        { field: "name", message: "Role name already exists" },
      ]);
    }

    const created = await rolesRepository.create(organizationId, input);
    return formatRole(created);
  },

  async update(organizationId: string | null, id: string, input: UpdateRoleInput, aboneh = false) {
    const existing = await rolesRepository.findById(organizationId, id);
    if (!existing) {
      throw new NotFoundError("Role not found");
    }

    if (organizationId === null && existing.name === "Super Admin") {
      throw new ForbiddenError("The default Super Admin role cannot be modified");
    }

    if (organizationId === null && input.nameAr === null) {
      throw new BadRequestError("Validation failed", [
        { field: "nameAr", message: "Arabic name is required" },
      ]);
    }

    if (input.permissions !== undefined) {
      validatePermissionsForScope(organizationId, input.permissions, aboneh);
    }

    if (input.name !== undefined && input.name !== existing.name) {
      const duplicate = await rolesRepository.findByName(organizationId, input.name);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictError("Role already exists", [
          { field: "name", message: "Role name already exists" },
        ]);
      }
    }

    const updated = await rolesRepository.update(organizationId, id, input);
    return formatRole(updated);
  },

  async remove(organizationId: string | null, id: string) {
    const existing = await rolesRepository.findById(organizationId, id);
    if (!existing) {
      throw new NotFoundError("Role not found");
    }

    if (organizationId === null && existing.name === "Super Admin") {
      throw new ForbiddenError("The default Super Admin role cannot be deleted");
    }

    const assignedCount = await rolesRepository.countAssignedAdmins(organizationId, id);
    if (assignedCount > 0) {
      throw new ConflictError("Role is assigned to admins and cannot be deleted");
    }

    await rolesRepository.delete(organizationId, id);
    return {};
  },
};
