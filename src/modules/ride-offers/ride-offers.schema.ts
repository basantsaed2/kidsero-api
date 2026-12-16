import { z } from "zod";
import { positiveMoneySchema } from "../../core/utils/money";

const id = (field: string) => z.string({ error: `${field} is required` }).trim().min(1, `${field} is required`);

const placeSchema = z.object({
  address: z.string({ error: "address is required" }).trim().min(1, "address is required").max(500),
  lat: z.number({ error: "lat must be a number" }).min(-90).max(90),
  lng: z.number({ error: "lng must be a number" }).min(-180).max(180),
});

const isRealDate = (text: string) => {
  const d = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(text);
};

export const createRideOfferSchema = z.object({
  studentId: id("studentId"),
  pickup: placeSchema,
  destination: placeSchema,
  suggestedPrice: positiveMoneySchema("suggestedPrice"),
  date: z
    .string({ error: "date is required" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .refine(isRealDate, "date is not a valid date"),
  time: z.string({ error: "time is required" }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time must be HH:mm"),
});

export const createRideOfferReplySchema = z.object({
  price: positiveMoneySchema("price"),
  driverId: id("driverId"),
  vehicleId: id("vehicleId"),
  note: z.string().trim().max(500).nullable().optional(),
});

export const rideOfferListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const parentRideOfferListQuerySchema = rideOfferListQuerySchema.extend({
  studentId: z.string().trim().min(1).optional(),
});

export type CreateRideOfferInput = z.infer<typeof createRideOfferSchema>;
export type CreateRideOfferReplyInput = z.infer<typeof createRideOfferReplySchema>;
export type RideOfferListQuery = z.infer<typeof rideOfferListQuerySchema>;
export type ParentRideOfferListQuery = z.infer<typeof parentRideOfferListQuerySchema>;
