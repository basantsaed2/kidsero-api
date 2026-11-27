import { z } from "zod";

export const cityListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  countryId: z.string().trim().min(1).optional(),
});

export const createCitySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  countryId: z.string().trim().min(1, "Country ID is required"),
});

export const updateCitySchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  countryId: z.string().trim().min(1, "Country ID cannot be empty").optional(),
});

export type CreateCityInput = z.infer<typeof createCitySchema>;
export type UpdateCityInput = z.infer<typeof updateCitySchema>;
