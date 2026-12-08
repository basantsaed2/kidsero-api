import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";
import { dateSchema, endNotBeforeStart } from "../../core/utils/date-range";

/** POST /api/financial/login (contract v1.3 §8.1). */
export const financialLoginSchema = z.object({
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(1, "Password is required"),
});

/** PUT /api/financial/profile (§8.1). isOutsource is not editable here (strict → 400). */
export const financialProfileUpdateSchema = z
  .object({
    name: z.string().trim().min(1, "Name cannot be empty").optional(),
    nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
    phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
    password: z.string().min(6, "Password must be at least 6 characters").optional(),
    logo: fileUploadSchema.nullable().optional(),
  })
  .strict();

/** GET /dashboard and GET /reports (§8.2, §8.7): both dates required (APP_TIMEZONE days). */
export const requiredDateRangeQuerySchema = z
  .object({ startDate: dateSchema("startDate"), endDate: dateSchema("endDate") })
  .refine(endNotBeforeStart, { message: "endDate must not be before startDate", path: ["endDate"] });

/** GET /wallet/transactions (§8.6): page, limit, optional dates. */
export const departmentTransactionsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    startDate: dateSchema("startDate").optional(),
    endDate: dateSchema("endDate").optional(),
  })
  .refine(endNotBeforeStart, { message: "endDate must not be before startDate", path: ["endDate"] });

export type FinancialLoginInput = z.infer<typeof financialLoginSchema>;
export type FinancialProfileUpdateInput = z.infer<typeof financialProfileUpdateSchema>;
export type DateRangeQuery = z.infer<typeof requiredDateRangeQuerySchema>;
export type DepartmentTransactionsQuery = z.infer<typeof departmentTransactionsQuerySchema>;
