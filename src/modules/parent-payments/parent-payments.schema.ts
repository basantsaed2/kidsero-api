import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

/**
 * POST /api/parents/subscribe (contract v1.4 §11.5, replaces §9.1). No
 * paymentReference any more. receipt: a FileUpload for a manual method, absent
 * or null for an integration method (checked in the service with the method).
 */
export const subscribeSchema = z.object({
  parentPlanId: z.string({ error: "parentPlanId is required" }).trim().min(1, "parentPlanId is required"),
  paymentMethodId: z.string({ error: "paymentMethodId is required" }).trim().min(1, "paymentMethodId is required"),
  receipt: fileUploadSchema.nullable().optional(),
});

export const PARENT_PAYMENT_STATUSES = ["pending", "approved", "rejected", "processing", "paid", "failed"] as const;

/** GET /api/superadmin/parent-payments. */
export const adminParentPaymentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  // §11.5 lists six statuses; refunded (gateway refund/void) is accepted as an extension.
  status: z.enum([...PARENT_PAYMENT_STATUSES, "refunded"]).optional(),
  type: z.enum(["manual", "integration"]).optional(),
  purpose: z.enum(["subscription", "wallet"]).optional(),
});

/** POST /api/superadmin/parent-payments/{id}/reject. */
export const rejectParentPaymentSchema = z.object({
  reason: z.string({ error: "reason is required" }).trim().min(1, "reason is required").max(1000, "reason is too long"),
});

export type SubscribeInput = z.infer<typeof subscribeSchema>;
export type AdminParentPaymentListQuery = z.infer<typeof adminParentPaymentListQuerySchema>;
