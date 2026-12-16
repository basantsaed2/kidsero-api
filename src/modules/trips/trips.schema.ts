import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const tripStudentItemSchema = z.object({
  studentId: z.string().trim().min(1, "studentId is required"),
  // Optional pickup point assignment (v1.2). Must belong to the trip's route (validated in service).
  pickupPointId: z.string().trim().min(1).nullable().optional(),
});

export const tripListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  status: z.enum(["notStarted", "inProgress", "finished", "canceled"]).optional(),
  rideType: z.enum(["morning", "afternoon"]).optional(),
  driverId: z.string().trim().min(1).optional(),
  vehicleId: z.string().trim().min(1).optional(),
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").optional(),
});

export const createTripSchema = z.object({
  rideName: z.string().trim().min(1, "Ride name is required"),
  rideNameAr: z.string().trim().min(1).nullable().optional(),
  rideType: z.enum(["morning", "afternoon"]),
  frequency: z.enum(["once", "repeat"]),
  repeatType: z.enum(["limited", "unlimited"]).nullable().optional(),
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD"),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").nullable().optional(),
  startTime: z.string().regex(timeRegex, "startTime must be HH:mm"),
  driverId: z.string().trim().min(1, "driverId is required"),
  coordinatorId: z.string().trim().min(1).nullable().optional(),
  vehicleId: z.string().trim().min(1, "vehicleId is required"),
  routeId: z.string().trim().min(1, "routeId is required"),
  students: z.array(tripStudentItemSchema).default([]),
  // Contract v1.7 §20: required on an Aboneh trip, refused on a school trip (checked in the service).
  price: positiveMoneySchema("price").optional(),
});

export const updateTripSchema = z.object({
  rideName: z.string().trim().min(1, "Ride name cannot be empty").optional(),
  rideNameAr: z.string().trim().min(1).nullable().optional(),
  rideType: z.enum(["morning", "afternoon"]).optional(),
  frequency: z.enum(["once", "repeat"]).optional(),
  repeatType: z.enum(["limited", "unlimited"]).nullable().optional(),
  startDate: z.string().regex(isoDateRegex, "startDate must be YYYY-MM-DD").optional(),
  endDate: z.string().regex(isoDateRegex, "endDate must be YYYY-MM-DD").nullable().optional(),
  startTime: z.string().regex(timeRegex, "startTime must be HH:mm").optional(),
  driverId: z.string().trim().min(1, "driverId cannot be empty").optional(),
  coordinatorId: z.string().trim().min(1).nullable().optional(),
  vehicleId: z.string().trim().min(1, "vehicleId cannot be empty").optional(),
  routeId: z.string().trim().min(1, "routeId cannot be empty").optional(),
  students: z.array(tripStudentItemSchema).optional(),
  price: positiveMoneySchema("price").optional(),
});

export type CreateTripInput = z.infer<typeof createTripSchema>;
export type UpdateTripInput = z.infer<typeof updateTripSchema>;
