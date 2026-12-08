import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

/** Contract v1.3 §6.1 / §8.6: { amount > 0, note? }. */
export const payoutRequestSchema = z.object({
  amount: positiveMoneySchema("Amount"),
  note: z.string().trim().max(500, "note must be at most 500 characters").nullable().optional(),
});

/** Contract v1.3 §6.1 / §8.6: page, limit, status. */
export const payoutListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
});

/** Contract v1.3 §5.4: + organizationId. */
export const adminPayoutListQuerySchema = payoutListQuerySchema.extend({
  organizationId: z.string().trim().min(1).optional(),
});

/** Contract v1.3 §5.4: reason is required. */
export const rejectPayoutSchema = z.object({
  reason: z.string().trim().min(1, "reason is required").max(500, "reason must be at most 500 characters"),
});

export type PayoutRequestInput = z.infer<typeof payoutRequestSchema>;
export type PayoutListQuery = z.infer<typeof payoutListQuerySchema>;
export type AdminPayoutListQuery = z.infer<typeof adminPayoutListQuerySchema>;
