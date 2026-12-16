import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";
import { createOrganizationSchema, updateOrganizationSchema } from "../organizations/organizations.schema";

/** School-only fields: an Aboneh organization has no plan and no collection dates (§19). */
const notForAboneh = (field: string) =>
  z.never({ error: `${field} is not used for an Aboneh organization` }).optional();

const schoolOnly = {
  planId: notForAboneh("planId"),
  orgTypeId: notForAboneh("orgTypeId"),
  orgCollectCash: notForAboneh("orgCollectCash"),
  cuttingDate: notForAboneh("cuttingDate"),
  dueDuration: notForAboneh("dueDuration"),
  collectDate: notForAboneh("collectDate"),
};

const billing = {
  fixedPeriod: z.enum(["monthly", "annual"]).nullable().optional(),
  fixedAmount: positiveMoneySchema("fixedAmount").nullable().optional(),
  percentage: positiveMoneySchema("percentage")
    .refine((n) => n <= 100, "percentage must be at most 100")
    .nullable()
    .optional(),
};

const billingModel = z.enum(["fixed", "percentage"], { error: "billingModel must be fixed or percentage" });

/** Which fields each model needs is checked in the service (PUT merges with the stored row). */
export const createAbonehSchema = createOrganizationSchema.extend({ ...schoolOnly, ...billing, billingModel });

export const updateAbonehSchema = updateOrganizationSchema.extend({
  ...schoolOnly,
  ...billing,
  billingModel: billingModel.optional(),
});

export const abonehListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().optional(),
  status: z.enum(["active", "inActive"]).optional(),
  billingModel: z.enum(["fixed", "percentage"]).optional(),
});

export type CreateAbonehInput = z.infer<typeof createAbonehSchema>;
export type UpdateAbonehInput = z.infer<typeof updateAbonehSchema>;
export type AbonehListQuery = z.infer<typeof abonehListQuerySchema>;
