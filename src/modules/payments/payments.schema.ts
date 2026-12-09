import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

/**
 * POST /api/parents/payments (extension, not in the contract): since v1.4 it
 * starts WALLET charges only (§9.2 still sends paymentReference = payments.id).
 * A parent plan is paid with POST /subscribe (§11.5): purpose "subscription" → 400.
 */
export const createPaymentSchema = z
  .object({
    purpose: z.literal("wallet", { error: "purpose must be wallet (parent plans are paid with POST /subscribe)" }),
    studentId: z.string({ error: "studentId is required" }).trim().min(1, "studentId is required"),
    amount: positiveMoneySchema("Amount"),
  })
  .strict();

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
