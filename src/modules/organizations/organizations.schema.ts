import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const organizationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  status: z.enum(["active", "inActive"]).optional(),
  cityId: z.string().trim().min(1).optional(),
  orgTypeId: z.string().trim().min(1).optional(),
});

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  email: z.string().trim().email("Email is invalid"),
  phone: z.string().trim().min(1, "Phone is required"),
  address: z.string().trim().min(1, "Address is required"),
  addressAr: z.string().trim().min(1, "Arabic address is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  logo: fileUploadSchema.nullable().optional(),
  cityId: z.string().trim().min(1, "City ID is required"),
  countryId: z.string().trim().min(1, "Country ID is required"),
  orgTypeId: z.string().trim().min(1, "Organization type ID is required"),
  // Contract v1.4 §10: required on create (an id from GET /plan/select).
  planId: z.string({ error: "planId is required" }).trim().min(1, "planId is required"),
  orgCollectCash: z.boolean(),
  status: z.enum(["active", "inActive"]),
  cuttingDate: z.string().regex(isoDateRegex, "cuttingDate must be YYYY-MM-DD").nullable().optional(),
  dueDuration: z.number().int().min(0, "dueDuration must be >= 0").nullable().optional(),
  collectDate: z.string().regex(isoDateRegex, "collectDate must be YYYY-MM-DD").nullable().optional(),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  email: z.string().trim().email("Email is invalid").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  address: z.string().trim().min(1, "Address cannot be empty").optional(),
  addressAr: z.string().trim().min(1, "Arabic address cannot be empty").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  logo: fileUploadSchema.nullable().optional(),
  cityId: z.string().trim().min(1, "City ID cannot be empty").optional(),
  countryId: z.string().trim().min(1, "Country ID cannot be empty").optional(),
  orgTypeId: z.string().trim().min(1, "Organization type ID cannot be empty").optional(),
  // Contract v1.4 §10: omit keeps the plan; a plan id sets or changes it; null → 400.
  planId: z.string({ error: "planId must be a plan id" }).trim().min(1, "planId cannot be empty").optional(),
  orgCollectCash: z.boolean().optional(),
  status: z.enum(["active", "inActive"]).optional(),
  cuttingDate: z.string().regex(isoDateRegex, "cuttingDate must be YYYY-MM-DD").nullable().optional(),
  dueDuration: z.number().int().min(0, "dueDuration must be >= 0").nullable().optional(),
  collectDate: z.string().regex(isoDateRegex, "collectDate must be YYYY-MM-DD").nullable().optional(),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
