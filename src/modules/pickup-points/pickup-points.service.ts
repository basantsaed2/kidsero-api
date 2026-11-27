import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { pickupPointsRepository } from "./pickup-points.repository";
import { CreatePickupPointInput, UpdatePickupPointInput } from "./pickup-points.schema";

function formatPickupPoint(point: {
  id: string;
  pickupPointName: string;
  pickupPointNameAr: string | null;
  address: string;
  addressAr: string | null;
  lat: number;
  lng: number;
  zoneId: string;
  zone: { name: string; nameAr: string };
}) {
  return {
    id: point.id,
    pickupPointName: point.pickupPointName,
    pickupPointNameAr: point.pickupPointNameAr ?? null,
    address: point.address,
    addressAr: point.addressAr ?? null,
    lat: point.lat,
    lng: point.lng,
    zoneId: point.zoneId,
    zoneName: point.zone.name,
    zoneNameAr: point.zone.nameAr,
  };
}

export const pickupPointsService = {
  async list(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const zoneId = typeof query.zoneId === "string" && query.zoneId ? query.zoneId : undefined;

    const { items, total } = await pickupPointsRepository.findMany(organizationId, {
      skip,
      take: limit,
      search,
      zoneId,
    });

    return buildPaginatedResult(items.map(formatPickupPoint), total, page, limit);
  },

  async getById(organizationId: string, id: string) {
    const point = await pickupPointsRepository.findById(organizationId, id);
    if (!point) throw new NotFoundError("Pickup point not found");
    return formatPickupPoint(point);
  },

  async create(organizationId: string, input: CreatePickupPointInput) {
    const zone = await pickupPointsRepository.findZoneInOrgCity(organizationId, input.zoneId);
    if (!zone) {
      throw new BadRequestError("Validation failed", [
        { field: "zoneId", message: "Zone not found in organization's city" },
      ]);
    }

    const created = await pickupPointsRepository.create(organizationId, {
      pickupPointName: input.pickupPointName,
      pickupPointNameAr: input.pickupPointNameAr ?? null,
      address: input.address,
      addressAr: input.addressAr ?? null,
      lat: input.lat,
      lng: input.lng,
      zoneId: input.zoneId,
    });

    return formatPickupPoint(created);
  },

  async update(organizationId: string, id: string, input: UpdatePickupPointInput) {
    const existing = await pickupPointsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Pickup point not found");

    if (input.zoneId !== undefined) {
      const zone = await pickupPointsRepository.findZoneInOrgCity(organizationId, input.zoneId);
      if (!zone) {
        throw new BadRequestError("Validation failed", [
          { field: "zoneId", message: "Zone not found in organization's city" },
        ]);
      }
    }

    const updateData: Parameters<typeof pickupPointsRepository.update>[2] = {};
    if (input.pickupPointName !== undefined) updateData.pickupPointName = input.pickupPointName;
    if (input.pickupPointNameAr !== undefined) updateData.pickupPointNameAr = input.pickupPointNameAr;
    if (input.address !== undefined) updateData.address = input.address;
    if (input.addressAr !== undefined) updateData.addressAr = input.addressAr;
    if (input.lat !== undefined) updateData.lat = input.lat;
    if (input.lng !== undefined) updateData.lng = input.lng;
    if (input.zoneId !== undefined) updateData.zoneId = input.zoneId;

    const updated = await pickupPointsRepository.update(organizationId, id, updateData);
    return formatPickupPoint(updated);
  },

  async remove(organizationId: string, id: string) {
    const existing = await pickupPointsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Pickup point not found");

    if (await pickupPointsRepository.isInUse(organizationId, id)) {
      throw new ConflictError("Pickup point is used in routes and cannot be deleted");
    }

    await pickupPointsRepository.delete(organizationId, id);
    return {};
  },
};
