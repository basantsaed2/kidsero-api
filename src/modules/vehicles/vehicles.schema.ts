import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const vehicleListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  vehicleTypeId: z.string().trim().min(1).optional(),
});

export const createVehicleSchema = z.object({
  busNum: z.string().trim().min(1, "Bus number is required"),
  plateNum: z.string().trim().min(1, "Plate number is required"),
  maxSeats: z.number().int().min(1, "Max seats must be at least 1"),
  licenseImage: fileUploadSchema,
  licenseExpiryDate: z.string().regex(isoDateRegex, "licenseExpiryDate must be YYYY-MM-DD"),
  vehicleTypeId: z.string().trim().min(1, "Vehicle type ID is required"),
  busImage: fileUploadSchema.nullable().optional(),
});

export const updateVehicleSchema = z.object({
  busNum: z.string().trim().min(1, "Bus number cannot be empty").optional(),
  plateNum: z.string().trim().min(1, "Plate number cannot be empty").optional(),
  maxSeats: z.number().int().min(1, "Max seats must be at least 1").optional(),
  licenseImage: fileUploadSchema.nullable().optional(),
  licenseExpiryDate: z.string().regex(isoDateRegex, "licenseExpiryDate must be YYYY-MM-DD").optional(),
  vehicleTypeId: z.string().trim().min(1, "Vehicle type ID cannot be empty").optional(),
  busImage: fileUploadSchema.nullable().optional(),
});

export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type ImportVehicleInput = Omit<CreateVehicleInput, "licenseImage" | "busImage">;
export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;
