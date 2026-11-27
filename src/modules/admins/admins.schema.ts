import { z } from "zod";

export const adminListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export const createAdminSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Email is invalid"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  roleId: z.string().trim().min(1, "Role ID is required"),
});

export const updateAdminSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  email: z.string().trim().email("Email is invalid").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  roleId: z.string().trim().min(1, "Role ID cannot be empty").optional(),
});

export type CreateAdminInput = z.infer<typeof createAdminSchema>;
export type UpdateAdminInput = z.infer<typeof updateAdminSchema>;
