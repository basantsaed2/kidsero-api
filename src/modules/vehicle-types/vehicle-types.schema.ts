import { z } from "zod";

export const vehicleTypeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  status: z.enum(["active", "inActive"]).optional(),
});

export const createVehicleTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  capacity: z.number().int().min(1, "Capacity must be at least 1"),
  status: z.enum(["active", "inActive"]),
});

export const updateVehicleTypeSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  capacity: z.number().int().min(1, "Capacity must be at least 1").optional(),
  status: z.enum(["active", "inActive"]).optional(),
});

export type CreateVehicleTypeInput = z.infer<typeof createVehicleTypeSchema>;
export type UpdateVehicleTypeInput = z.infer<typeof updateVehicleTypeSchema>;
