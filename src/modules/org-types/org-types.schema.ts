import { z } from "zod";

export const orgTypeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export const createOrgTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
});

export const updateOrgTypeSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
});

export type CreateOrgTypeInput = z.infer<typeof createOrgTypeSchema>;
export type UpdateOrgTypeInput = z.infer<typeof updateOrgTypeSchema>;
