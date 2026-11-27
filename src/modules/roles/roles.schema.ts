import { z } from "zod";

const permissionItemSchema = z.object({
  name: z.string().trim().min(1, "Permission name is required"),
  actions: z
    .array(z.enum(["view", "create", "update", "delete"]))
    .min(1, "At least one action is required"),
});

export const roleListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export function createRoleBodySchema(requireArabic: boolean) {
  return z.object({
    name: z.string().trim().min(1, "Name is required"),
    nameAr: requireArabic
      ? z.string().trim().min(1, "Arabic name is required")
      : z.string().trim().min(1).nullable().optional(),
    permissions: z.array(permissionItemSchema).default([]),
  });
}

export const updateRoleBodySchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").nullable().optional(),
  permissions: z.array(permissionItemSchema).optional(),
});

export type RolePermissionInput = z.infer<typeof permissionItemSchema>;
export type CreateRoleInput = {
  name: string;
  nameAr?: string | null | undefined;
  permissions: RolePermissionInput[];
};
export type UpdateRoleInput = z.infer<typeof updateRoleBodySchema>;
