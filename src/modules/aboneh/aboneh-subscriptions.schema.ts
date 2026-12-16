import { z } from "zod";

const status = z.enum(["pending", "accepted", "rejected", "canceled"]).optional();

export const subscriptionRequestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status,
});

export const rejectSubscriptionRequestSchema = z.object({
  reason: z.string({ error: "reason is required" }).trim().min(1, "reason is required").max(500),
});

export const createAbonehSubscriptionSchema = z.object({
  studentId: z.string({ error: "studentId is required" }).trim().min(1, "studentId is required"),
  tripId: z.string({ error: "tripId is required" }).trim().min(1, "tripId is required"),
});

export const parentAbonehSubscriptionQuerySchema = z.object({
  studentId: z.string().trim().min(1).optional(),
  status,
});

export type SubscriptionRequestListQuery = z.infer<typeof subscriptionRequestListQuerySchema>;
export type CreateAbonehSubscriptionInput = z.infer<typeof createAbonehSubscriptionSchema>;
export type ParentAbonehSubscriptionQuery = z.infer<typeof parentAbonehSubscriptionQuerySchema>;
