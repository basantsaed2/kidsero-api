import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

const statusSchema = z.enum(["active", "inActive"]);

/** GET /api/superadmin/parent-plans (contract v1.3 §5.3, list filters per §0.4). */
export const parentPlanListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  status: statusSchema.optional(),
});

const durationDaysSchema = z
  .number({ error: "durationDays must be a number" })
  .int("durationDays must be an integer")
  .min(1, "durationDays must be greater than 0")
  .max(3650, "durationDays must be at most 3650");

/** POST /api/superadmin/parent-plans (contract v1.3 §5.3). */
export const createParentPlanSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  description: z.string().trim().min(1, "Description is required"),
  descriptionAr: z.string().trim().min(1, "Arabic description is required"),
  price: positiveMoneySchema("Price"),
  durationDays: durationDaysSchema,
  includesFinancial: z.boolean(),
  includesTracking: z.boolean(),
  status: statusSchema,
});

/** PUT /api/superadmin/parent-plans/{id}: every key optional. */
export const updateParentPlanSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  description: z.string().trim().min(1, "Description cannot be empty").optional(),
  descriptionAr: z.string().trim().min(1, "Arabic description cannot be empty").optional(),
  price: positiveMoneySchema("Price").optional(),
  durationDays: durationDaysSchema.optional(),
  includesFinancial: z.boolean().optional(),
  includesTracking: z.boolean().optional(),
  status: statusSchema.optional(),
});

export type ParentPlanListQuery = z.infer<typeof parentPlanListQuerySchema>;
export type CreateParentPlanInput = z.infer<typeof createParentPlanSchema>;
export type UpdateParentPlanInput = z.infer<typeof updateParentPlanSchema>;
