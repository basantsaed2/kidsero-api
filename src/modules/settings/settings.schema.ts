import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createSettingsSchema = z.object({
  cuttingDate: z.string().regex(isoDateRegex, "cuttingDate must be YYYY-MM-DD"),
  dueDuration: z.number().int().min(0, "dueDuration must be >= 0"),
  collectDate: z.string().regex(isoDateRegex, "collectDate must be YYYY-MM-DD"),
});

export const updateSettingsSchema = z.object({
  cuttingDate: z.string().regex(isoDateRegex, "cuttingDate must be YYYY-MM-DD").optional(),
  dueDuration: z.number().int().min(0, "dueDuration must be >= 0").optional(),
  collectDate: z.string().regex(isoDateRegex, "collectDate must be YYYY-MM-DD").optional(),
});

export type CreateSettingsInput = z.infer<typeof createSettingsSchema>;
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
