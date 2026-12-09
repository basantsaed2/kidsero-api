import { z } from "zod";
import { dateSchema, endNotBeforeStart } from "../../core/utils/date-range";

/**
 * POST /api/financial/pay (contract v1.3 §8.5, v1.5 §12.2: the student is found
 * by studentCode, read from the bracelet or typed). Strict: extra keys, such as
 * the old braceletNfcId, → 400.
 */
export const paySchema = z
  .object({
    studentCode: z.string({ error: "studentCode is required" }).trim().min(1, "studentCode is required").max(191),
    items: z
      .array(
        z
          .object({
            productId: z.string({ error: "productId is required" }).trim().min(1, "productId is required"),
            variationId: z.string({ error: "variationId is required" }).trim().min(1, "variationId is required"),
            quantity: z
              .number({ error: "quantity must be a number" })
              .int("quantity must be an integer")
              .min(1, "quantity must be at least 1")
              .max(1000, "quantity must be at most 1000"),
          })
          .strict()
      )
      .min(1, "items must not be empty")
      .max(100, "At most 100 items"),
  })
  .strict();

/** GET /api/parents/purchases (contract v1.3 §9.5). */
export const parentPurchasesQuerySchema = z
  .object({
    studentId: z.string({ error: "studentId is required" }).trim().min(1, "studentId is required"),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    startDate: dateSchema("startDate").optional(),
    endDate: dateSchema("endDate").optional(),
  })
  .refine(endNotBeforeStart, { message: "endDate must not be before startDate", path: ["endDate"] });

export type PayInput = z.infer<typeof paySchema>;
export type ParentPurchasesQuery = z.infer<typeof parentPurchasesQuerySchema>;
