import { Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { zonesRepository } from "./zones.repository";
import { CreateZoneInput, LatLngPoint, UpdateZoneInput } from "./zones.schema";

function validateZoneGeometry(params: {
  zoneType: "circle" | "polygon";
  centerOfCoverageArea: LatLngPoint | null | undefined;
  coverageAreaRadius: number | null | undefined;
  points: LatLngPoint[] | null | undefined;
}) {
  if (params.zoneType === "circle") {
    if (!params.centerOfCoverageArea) {
      throw new BadRequestError("Validation failed", [
        { field: "centerOfCoverageArea", message: "centerOfCoverageArea is required for circle zones" },
      ]);
    }
    if (params.coverageAreaRadius === null || params.coverageAreaRadius === undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "coverageAreaRadius", message: "coverageAreaRadius is required for circle zones" },
      ]);
    }
    if (params.points !== null && params.points !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "points", message: "points must be null for circle zones" },
      ]);
    }
  } else {
    if (!params.points || params.points.length < 3) {
      throw new BadRequestError("Validation failed", [
        { field: "points", message: "points must contain at least 3 coordinates for polygon zones" },
      ]);
    }
    if (params.centerOfCoverageArea !== null && params.centerOfCoverageArea !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "centerOfCoverageArea", message: "centerOfCoverageArea must be null for polygon zones" },
      ]);
    }
    if (params.coverageAreaRadius !== null && params.coverageAreaRadius !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "coverageAreaRadius", message: "coverageAreaRadius must be null for polygon zones" },
      ]);
    }
  }
}

function formatZone(zone: {
  id: string;
  name: string;
  nameAr: string;
  cityId: string;
  zoneType: "circle" | "polygon";
  centerOfCoverageArea: unknown;
  coverageAreaRadius: number | null;
  points: unknown;
  city: { name: string; nameAr: string };
}) {
  return {
    id: zone.id,
    name: zone.name,
    nameAr: zone.nameAr,
    cityId: zone.cityId,
    cityName: zone.city.name,
    cityNameAr: zone.city.nameAr,
    zoneType: zone.zoneType,
    centerOfCoverageArea: (zone.centerOfCoverageArea as LatLngPoint | null) ?? null,
    coverageAreaRadius: zone.coverageAreaRadius ?? null,
    points: (zone.points as LatLngPoint[] | null) ?? null,
  };
}

export const zonesService = {
  async list(organizationId: string | null, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    let cityId = typeof query.cityId === "string" && query.cityId ? query.cityId : undefined;

    if (organizationId !== null) {
      const org = await zonesRepository.findOrgCityId(organizationId);
      if (!org) throw new NotFoundError("Organization not found");
      cityId = org.cityId;
    }

    const { items, total } = await zonesRepository.findMany({ skip, take: limit, search, cityId });
    return buildPaginatedResult(items.map(formatZone), total, page, limit);
  },

  async getById(organizationId: string | null, id: string) {
    const zone = await zonesRepository.findById(id);
    if (!zone) throw new NotFoundError("Zone not found");

    if (organizationId !== null) {
      const org = await zonesRepository.findOrgCityId(organizationId);
      if (!org || zone.cityId !== org.cityId) {
        throw new NotFoundError("Zone not found");
      }
    }

    return formatZone(zone);
  },

  async create(input: CreateZoneInput) {
    const city = await zonesRepository.cityExists(input.cityId);
    if (!city) {
      throw new BadRequestError("Validation failed", [
        { field: "cityId", message: "City not found" },
      ]);
    }

    validateZoneGeometry({
      zoneType: input.zoneType,
      centerOfCoverageArea: input.centerOfCoverageArea ?? null,
      coverageAreaRadius: input.coverageAreaRadius ?? null,
      points: input.points ?? null,
    });

    const created = await zonesRepository.create({
      name: input.name,
      nameAr: input.nameAr,
      cityId: input.cityId,
      zoneType: input.zoneType,
      centerOfCoverageArea:
        input.zoneType === "circle" && input.centerOfCoverageArea
          ? (input.centerOfCoverageArea as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
      coverageAreaRadius: input.zoneType === "circle" ? (input.coverageAreaRadius ?? null) : null,
      points:
        input.zoneType === "polygon" && input.points
          ? (input.points as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
    });

    return formatZone(created);
  },

  async update(organizationId: string | null, id: string, input: UpdateZoneInput) {
    const existing = await zonesRepository.findById(id);
    if (!existing) throw new NotFoundError("Zone not found");

    if (organizationId !== null) {
      const org = await zonesRepository.findOrgCityId(organizationId);
      if (!org || existing.cityId !== org.cityId) {
        throw new NotFoundError("Zone not found");
      }
      if (input.cityId !== undefined && input.cityId !== org.cityId) {
        throw new ForbiddenError("Cannot move zone to another city");
      }
    } else if (input.cityId !== undefined) {
      const city = await zonesRepository.cityExists(input.cityId);
      if (!city) {
        throw new BadRequestError("Validation failed", [
          { field: "cityId", message: "City not found" },
        ]);
      }
    }

    const nextZoneType = input.zoneType ?? existing.zoneType;
    const nextCenter =
      input.centerOfCoverageArea !== undefined
        ? input.centerOfCoverageArea
        : (existing.centerOfCoverageArea as LatLngPoint | null);
    const nextRadius =
      input.coverageAreaRadius !== undefined ? input.coverageAreaRadius : existing.coverageAreaRadius;
    const nextPoints =
      input.points !== undefined ? input.points : (existing.points as LatLngPoint[] | null);

    validateZoneGeometry({
      zoneType: nextZoneType,
      centerOfCoverageArea: nextCenter,
      coverageAreaRadius: nextRadius,
      points: nextPoints,
    });

    const updateData: Parameters<typeof zonesRepository.update>[1] = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.nameAr !== undefined && input.nameAr !== null) updateData.nameAr = input.nameAr;
    if (input.cityId !== undefined) updateData.cityId = input.cityId;
    if (input.zoneType !== undefined) updateData.zoneType = input.zoneType;
    if (input.centerOfCoverageArea !== undefined) {
      updateData.centerOfCoverageArea =
        input.centerOfCoverageArea === null
          ? Prisma.DbNull
          : (input.centerOfCoverageArea as unknown as Prisma.InputJsonValue);
    }
    if (input.coverageAreaRadius !== undefined) {
      updateData.coverageAreaRadius = input.coverageAreaRadius;
    }
    if (input.points !== undefined) {
      updateData.points =
        input.points === null
          ? Prisma.DbNull
          : (input.points as unknown as Prisma.InputJsonValue);
    }

    const updated = await zonesRepository.update(id, updateData);
    return formatZone(updated);
  },

  async remove(id: string) {
    const existing = await zonesRepository.findById(id);
    if (!existing) throw new NotFoundError("Zone not found");

    if (await zonesRepository.isInUse(id)) {
      throw new ConflictError("Zone is in use and cannot be deleted");
    }

    await zonesRepository.delete(id);
    return {};
  },
};
