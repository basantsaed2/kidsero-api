import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

const studentId = z.string({ error: "studentId is required" }).trim().min(1, "studentId is required");

/** GET /api/parents/purchase-limits . */
export const purchaseLimitQuerySchema = z.object({ studentId });

/** PUT /api/parents/purchase-limits: dailyLimit > 0, or null to remove the limit. */
export const setPurchaseLimitSchema = z.object({ studentId, dailyLimit: positiveMoneySchema("dailyLimit").nullable() }).strict();

export type SetPurchaseLimitInput = z.infer<typeof setPurchaseLimitSchema>;
