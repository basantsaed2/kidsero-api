import { z } from "zod";

export const pickupPointListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  zoneId: z.string().trim().min(1).optional(),
});

export const createPickupPointSchema = z.object({
  pickupPointName: z.string().trim().min(1, "Pickup point name is required"),
  pickupPointNameAr: z.string().trim().min(1).nullable().optional(),
  address: z.string().trim().min(1, "Address is required"),
  addressAr: z.string().trim().min(1).nullable().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  zoneId: z.string().trim().min(1, "Zone ID is required"),
});

export const updatePickupPointSchema = z.object({
  pickupPointName: z.string().trim().min(1, "Pickup point name cannot be empty").optional(),
  pickupPointNameAr: z.string().trim().min(1).nullable().optional(),
  address: z.string().trim().min(1, "Address cannot be empty").optional(),
  addressAr: z.string().trim().min(1).nullable().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  zoneId: z.string().trim().min(1, "Zone ID cannot be empty").optional(),
});

export type CreatePickupPointInput = z.infer<typeof createPickupPointSchema>;
export type UpdatePickupPointInput = z.infer<typeof updatePickupPointSchema>;
