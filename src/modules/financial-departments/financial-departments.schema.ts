import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

/**
 * Contract v1.3 §6.1. Wallet numbers are read-only: unknown keys such as
 * `wallet` or `availableBalance` are stripped and never reach the database.
 */
export const financialDepartmentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export const createFinancialDepartmentSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  isOutsource: z.boolean({ error: "isOutsource must be a boolean" }),
  logo: fileUploadSchema.nullable().optional(),
});

export const updateFinancialDepartmentSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  isOutsource: z.boolean({ error: "isOutsource must be a boolean" }).optional(),
  logo: fileUploadSchema.nullable().optional(),
});

export type CreateFinancialDepartmentInput = z.infer<typeof createFinancialDepartmentSchema>;
export type UpdateFinancialDepartmentInput = z.infer<typeof updateFinancialDepartmentSchema>;
