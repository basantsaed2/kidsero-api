import { z } from "zod";

/** paymentReference: our payments.id (provisional). Up to 191 chars (the column size). */
export const paymentReferenceSchema = z
  .string({ error: "paymentReference is required" })
  .trim()
  .min(1, "paymentReference is required")
  .max(191, "paymentReference is too long");

/** POST /api/parents/subscribe (contract v1.3 §9.1). */
export const subscribeSchema = z.object({
  parentPlanId: z.string({ error: "parentPlanId is required" }).trim().min(1, "parentPlanId is required"),
  paymentReference: paymentReferenceSchema,
});

export type SubscribeInput = z.infer<typeof subscribeSchema>;
