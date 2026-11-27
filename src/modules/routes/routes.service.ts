import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { routesRepository } from "./routes.repository";
import { CreateRouteInput, RoutePickupPointItem, UpdateRouteInput } from "./routes.schema";

function formatRoute(route: {
  id: string;
  routeName: string;
  routeNameAr: string | null;
  routePickupPoints: Array<{
    order: number;
    pickupPoint: {
      id: string;
      pickupPointName: string;
      pickupPointNameAr: string | null;
      lat: number;
      lng: number;
    };
  }>;
}) {
  return {
    id: route.id,
    routeName: route.routeName,
    routeNameAr: route.routeNameAr ?? null,
    pickupPoints: [...route.routePickupPoints]
      .sort((a, b) => a.order - b.order)
      .map((item) => ({
        pickupPointId: item.pickupPoint.id,
        pickupPointName: item.pickupPoint.pickupPointName,
        pickupPointNameAr: item.pickupPoint.pickupPointNameAr ?? null,
        lat: item.pickupPoint.lat,
        lng: item.pickupPoint.lng,
        order: item.order,
      })),
  };
}

async function validatePickupPoints(
  organizationId: string,
  points: RoutePickupPointItem[]
): Promise<RoutePickupPointItem[]> {
  const seenIds = new Set<string>();
  const seenOrders = new Set<number>();

  for (const pt of points) {
    if (seenIds.has(pt.pickupPointId)) {
      throw new BadRequestError("Validation failed", [
        { field: "pickupPoints", message: `Duplicate pickupPointId: ${pt.pickupPointId}` },
      ]);
    }
    if (seenOrders.has(pt.order)) {
      throw new BadRequestError("Validation failed", [
        { field: "pickupPoints", message: `Duplicate order: ${pt.order}` },
      ]);
    }
    seenIds.add(pt.pickupPointId);
    seenOrders.add(pt.order);
  }

  const sorted = [...points].sort((a, b) => a.order - b.order);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i]!.order !== i + 1) {
      throw new BadRequestError("Validation failed", [
        { field: "pickupPoints", message: "Pickup point orders must be sequential starting at 1" },
      ]);
    }
  }

  const ids = sorted.map((p) => p.pickupPointId);
  const foundIds = await routesRepository.findPickupPointsInOrg(organizationId, ids);
  if (foundIds.length !== ids.length) {
    throw new BadRequestError("Validation failed", [
      { field: "pickupPoints", message: "One or more pickup points were not found" },
    ]);
  }

  return sorted;
}

export const routesService = {
  async list(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await routesRepository.findMany(organizationId, {
      skip,
      take: limit,
      search,
    });
    return buildPaginatedResult(items.map(formatRoute), total, page, limit);
  },

  async getById(organizationId: string, id: string) {
    const route = await routesRepository.findById(organizationId, id);
    if (!route) throw new NotFoundError("Route not found");
    return formatRoute(route);
  },

  async create(organizationId: string, input: CreateRouteInput) {
    const sortedPoints = await validatePickupPoints(organizationId, input.pickupPoints);

    const created = await routesRepository.create(organizationId, {
      routeName: input.routeName,
      routeNameAr: input.routeNameAr ?? null,
      pickupPoints: sortedPoints,
    });

    return formatRoute(created);
  },

  async update(organizationId: string, id: string, input: UpdateRouteInput) {
    const existing = await routesRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Route not found");

    const updateData: Parameters<typeof routesRepository.update>[2] = {};
    if (input.routeName !== undefined) updateData.routeName = input.routeName;
    if (input.routeNameAr !== undefined) updateData.routeNameAr = input.routeNameAr;
    if (input.pickupPoints !== undefined) {
      updateData.pickupPoints = await validatePickupPoints(organizationId, input.pickupPoints);
    }

    const updated = await routesRepository.update(organizationId, id, updateData);
    return formatRoute(updated);
  },

  async remove(organizationId: string, id: string) {
    const existing = await routesRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Route not found");

    if (await routesRepository.isInUse(organizationId, id)) {
      throw new ConflictError("Route is used by trips and cannot be deleted");
    }

    await routesRepository.delete(organizationId, id);
    return {};
  },
};
