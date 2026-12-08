import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

/**
 * POST /api/parents/payments (extension, not in contract v1.3).
 * For a subscription the amount always comes from the plan in the database;
 * an `amount` key sent with purpose "subscription" is rejected (strict object).
 */
export const createPaymentSchema = z.discriminatedUnion("purpose", [
  z
    .object({
      purpose: z.literal("subscription"),
      parentPlanId: z.string().trim().min(1, "parentPlanId is required"),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("wallet"),
      studentId: z.string().trim().min(1, "studentId is required"),
      amount: positiveMoneySchema("Amount"),
    })
    .strict(),
]);

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
