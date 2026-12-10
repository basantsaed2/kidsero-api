import { z } from "zod";
import { dateSchema, endNotBeforeStart } from "../../core/utils/date-range";
import { fileUploadSchema } from "../../core/utils/file-storage";
import { positiveMoneySchema } from "../../core/utils/money";

const studentId = z.string({ error: "studentId is required" }).trim().min(1, "studentId is required");

/** GET /api/parents/wallet (contract v1.3 §9.2). */
export const walletQuerySchema = z.object({ studentId });

/** POST /api/parents/wallet/charge: uses paymentMethodId (manual with receipt, or integration). */
export const walletChargeSchema = z
  .object({
    studentId,
    amount: positiveMoneySchema("Amount"),
    paymentMethodId: z
      .string({ error: "paymentMethodId is required" })
      .trim()
      .min(1, "paymentMethodId is required"),
    receipt: fileUploadSchema.nullable().optional(),
  })
  .strict();

/** GET /api/parents/wallet/transactions (§9.2). */
export const walletTransactionsQuerySchema = z
  .object({
    studentId,
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    startDate: dateSchema("startDate").optional(),
    endDate: dateSchema("endDate").optional(),
  })
  .refine(endNotBeforeStart, { message: "endDate must not be before startDate", path: ["endDate"] });

export type WalletChargeInput = z.infer<typeof walletChargeSchema>;
export type WalletTransactionsQuery = z.infer<typeof walletTransactionsQuerySchema>;
