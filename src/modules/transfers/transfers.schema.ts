import { z } from "zod";

export const TRANSFER_STATUSES = ["pending", "accepted", "rejected", "canceled"] as const;

/** GET /api/organization/student-transfers */
export const transferListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(TRANSFER_STATUSES).optional(),
});

export type TransferListQuery = z.infer<typeof transferListQuerySchema>;
