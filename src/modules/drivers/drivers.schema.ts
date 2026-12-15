import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const driverListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export const createDriverSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  nationalId: z.string().trim().min(1, "National ID is required"),
  licenseExpiryDate: z.string().regex(isoDateRegex, "licenseExpiryDate must be YYYY-MM-DD"),
  licenseImage: fileUploadSchema,
  driverImage: fileUploadSchema.nullable().optional(),
  nationalIdImage: fileUploadSchema.nullable().optional(),
});

export const updateDriverSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  nationalId: z.string().trim().min(1, "National ID cannot be empty").optional(),
  licenseExpiryDate: z.string().regex(isoDateRegex, "licenseExpiryDate must be YYYY-MM-DD").optional(),
  licenseImage: fileUploadSchema.nullable().optional(),
  driverImage: fileUploadSchema.nullable().optional(),
  nationalIdImage: fileUploadSchema.nullable().optional(),
});

export const createCoordinatorSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  nationalId: z.string().trim().min(1, "National ID is required"),
  driverImage: fileUploadSchema.nullable().optional(),
  nationalIdImage: fileUploadSchema.nullable().optional(),
});

export const updateCoordinatorSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  nationalId: z.string().trim().min(1, "National ID cannot be empty").optional(),
  driverImage: fileUploadSchema.nullable().optional(),
  nationalIdImage: fileUploadSchema.nullable().optional(),
});

export type CreateDriverInput = z.infer<typeof createDriverSchema>;
export type ImportDriverInput = Omit<CreateDriverInput, "licenseImage" | "driverImage" | "nationalIdImage">;
export type UpdateDriverInput = z.infer<typeof updateDriverSchema>;
export type CreateCoordinatorInput = z.infer<typeof createCoordinatorSchema>;
export type UpdateCoordinatorInput = z.infer<typeof updateCoordinatorSchema>;
