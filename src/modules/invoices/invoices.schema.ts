import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const invoiceDateRangeQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
});

export const generateInvoiceQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD"),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD"),
});
