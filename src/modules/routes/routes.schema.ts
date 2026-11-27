import { z } from "zod";

const routePickupPointItemSchema = z.object({
  pickupPointId: z.string().trim().min(1, "pickupPointId is required"),
  order: z.number().int().min(1, "order must be >= 1"),
});

export const routeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

export const createRouteSchema = z.object({
  routeName: z.string().trim().min(1, "Route name is required"),
  routeNameAr: z.string().trim().min(1).nullable().optional(),
  pickupPoints: z.array(routePickupPointItemSchema).min(1, "At least one pickup point is required"),
});

export const updateRouteSchema = z.object({
  routeName: z.string().trim().min(1, "Route name cannot be empty").optional(),
  routeNameAr: z.string().trim().min(1).nullable().optional(),
  pickupPoints: z.array(routePickupPointItemSchema).min(1, "At least one pickup point is required").optional(),
});

export type RoutePickupPointItem = z.infer<typeof routePickupPointItemSchema>;
export type CreateRouteInput = z.infer<typeof createRouteSchema>;
export type UpdateRouteInput = z.infer<typeof updateRouteSchema>;
