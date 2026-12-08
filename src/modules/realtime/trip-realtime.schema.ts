import { z } from "zod";

/** Socket.IO client event location:update (contract v1.3 §0.10). Extra keys are rejected. */
export const locationUpdateSchema = z
  .object({
    tripId: z.string({ error: "tripId is required" }).trim().min(1, "tripId is required").max(64),
    lat: z.number({ error: "lat must be a number" }).min(-90, "lat must be between -90 and 90").max(90, "lat must be between -90 and 90"),
    lng: z
      .number({ error: "lng must be a number" })
      .min(-180, "lng must be between -180 and 180")
      .max(180, "lng must be between -180 and 180"),
  })
  .strict();

export type LocationUpdateInput = z.infer<typeof locationUpdateSchema>;
