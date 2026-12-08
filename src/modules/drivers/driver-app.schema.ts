import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const updateDriverProfileSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  image: fileUploadSchema.nullable().optional(),
});

export const driverTripsQuerySchema = z.object({
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
});

export const driverHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
});

// ── Driver actions: one strict schema each (contract v1.3 decision) ─────────

const tripIdField = z.string().trim().min(1, "tripId is required");
const pickupPointIdField = z.string().trim().min(1, "pickupPointId is required");

/** A list of distinct student ids (may be empty unless `min` says otherwise). */
function studentIdList(min = 0) {
  return z
    .array(z.string().trim().min(1, "studentIds must contain ids"))
    .min(min, `studentIds must contain at least ${min} id`)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, "studentIds must not contain duplicates");
}

/** POST /trip/start: studentIds only on afternoon trips (checked in the service). */
export const driverStartTripSchema = z
  .object({ tripId: tripIdField, studentIds: studentIdList().optional() })
  .strict();

/** POST /trip/end */
export const driverEndTripSchema = z.object({ tripId: tripIdField }).strict();

/** POST /trip/pickup-point/arrive */
export const driverArriveSchema = z
  .object({ tripId: tripIdField, pickupPointId: pickupPointIdField })
  .strict();

/** POST /trip/pickup-point/complete */
export const driverCompleteSchema = z
  .object({ tripId: tripIdField, pickupPointId: pickupPointIdField })
  .strict();

/** POST /trip/pickup-point/boarding (§7.1): the list may be empty. */
export const driverBoardingSchema = z
  .object({ tripId: tripIdField, pickupPointId: pickupPointIdField, studentIds: studentIdList() })
  .strict();

/** POST /trip/students/arrived-home (§7.2) */
export const driverArrivedHomeSchema = z
  .object({ tripId: tripIdField, studentIds: studentIdList(1) })
  .strict();

/** Kept for existing imports: the end/arrive shapes. */
export const driverTripActionSchema = driverEndTripSchema;
export const driverPickupPointActionSchema = driverArriveSchema;

export const tripAlertsQuerySchema = z.object({
  pickupPointId: z.string().trim().min(1).optional(),
});

export type UpdateDriverProfileInput = z.infer<typeof updateDriverProfileSchema>;
export type DriverTripActionInput = z.infer<typeof driverTripActionSchema>;
export type DriverStartTripInput = z.infer<typeof driverStartTripSchema>;
export type DriverBoardingInput = z.infer<typeof driverBoardingSchema>;
export type DriverArrivedHomeInput = z.infer<typeof driverArrivedHomeSchema>;
export type DriverPickupPointActionInput = z.infer<typeof driverPickupPointActionSchema>;
