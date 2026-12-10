import { z } from "zod";

export const planListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export const createPlanSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  pricePerStudent: z.number().min(0, "Price per student must be >= 0"),
  pricePerVehicle: z.number().min(0, "Price per vehicle must be >= 0"),
  features: z.array(z.string().trim().min(1)),
  featuresAr: z.array(z.string().trim().min(1)),
  freeStudentLimit: z.number().int().min(0, "Free student limit must be >= 0"),
  freeVehicleLimit: z.number().int().min(0, "Free vehicle limit must be >= 0"),
});

export const updatePlanSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  pricePerStudent: z.number().min(0, "Price per student must be >= 0").optional(),
  pricePerVehicle: z.number().min(0, "Price per vehicle must be >= 0").optional(),
  features: z.array(z.string().trim().min(1)).optional(),
  featuresAr: z.array(z.string().trim().min(1)).optional(),
  freeStudentLimit: z.number().int().min(0, "Free student limit must be >= 0").optional(),
  freeVehicleLimit: z.number().int().min(0, "Free vehicle limit must be >= 0").optional(),
});

export const assignPlanSchema = z.object({
  organizationId: z.string({ error: "organizationId is required" }).trim().min(1, "organizationId is required"),
  planId: z.string({ error: "planId is required" }).trim().min(1, "planId is required"),
});

export type CreatePlanInput = z.infer<typeof createPlanSchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
export type AssignPlanInput = z.infer<typeof assignPlanSchema>;
