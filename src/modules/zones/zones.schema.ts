import { z } from "zod";

const latLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const zoneListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  cityId: z.string().trim().min(1).optional(),
});

export const createZoneSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  cityId: z.string().trim().min(1, "City ID is required"),
  zoneType: z.enum(["circle", "polygon"]),
  centerOfCoverageArea: latLngSchema.nullable().optional(),
  coverageAreaRadius: z.number().int().positive("Radius must be positive").nullable().optional(),
  points: z.array(latLngSchema).nullable().optional(),
});

export const updateZoneSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").nullable().optional(),
  cityId: z.string().trim().min(1, "City ID cannot be empty").optional(),
  zoneType: z.enum(["circle", "polygon"]).optional(),
  centerOfCoverageArea: latLngSchema.nullable().optional(),
  coverageAreaRadius: z.number().int().positive("Radius must be positive").nullable().optional(),
  points: z.array(latLngSchema).nullable().optional(),
});

export type LatLngPoint = z.infer<typeof latLngSchema>;
export type CreateZoneInput = z.infer<typeof createZoneSchema>;
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;
