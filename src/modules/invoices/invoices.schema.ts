import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const invoiceDateRangeQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
});

/** POST /generate-invoice/{orgId} optional body (contract v1.6 §18). No body = no note. */
export const generateInvoiceBodySchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    note: z
      .string({ error: "note must be a string or null" })
      .trim()
      .max(1000, "note must be at most 1000 characters")
      .nullable()
      .optional()
      .transform((v) => v || null),
  })
);

export const generateInvoiceQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD"),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD"),
});
