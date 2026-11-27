import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const superadminDashboardQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
});

export const organizationDashboardQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
  tripStatus: z.enum(["notStarted", "inProgress", "finished", "canceled"]).optional(),
});
