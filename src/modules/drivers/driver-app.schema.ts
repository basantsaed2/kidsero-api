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

export const driverTripActionSchema = z.object({
  tripId: z.string().trim().min(1, "tripId is required"),
});

export const driverPickupPointActionSchema = z.object({
  tripId: z.string().trim().min(1, "tripId is required"),
  pickupPointId: z.string().trim().min(1, "pickupPointId is required"),
});

export const tripAlertsQuerySchema = z.object({
  pickupPointId: z.string().trim().min(1).optional(),
});

export type UpdateDriverProfileInput = z.infer<typeof updateDriverProfileSchema>;
export type DriverTripActionInput = z.infer<typeof driverTripActionSchema>;
export type DriverPickupPointActionInput = z.infer<typeof driverPickupPointActionSchema>;
