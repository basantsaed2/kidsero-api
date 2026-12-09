import { z } from "zod";

/** paymentReference: our payments.id (provisional). Up to 191 chars (the column size). */
export const paymentReferenceSchema = z
  .string({ error: "paymentReference is required" })
  .trim()
  .min(1, "paymentReference is required")
  .max(191, "paymentReference is too long");

