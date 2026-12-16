import bcrypt from "bcryptjs";
import { EntityStatus, Prisma } from "@prisma/client";
import { ABONEH_ORG_TYPE_CODE } from "../../config/constants";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { disconnectOrganizationSockets } from "../../core/events/realtime-events";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { organizationsRepository } from "./organizations.repository";
import { CreateOrganizationInput, UpdateOrganizationInput } from "./organizations.schema";

interface SettingsFallback {
  cuttingDate: string;
  dueDuration: number;
  collectDate: string;
}

function formatOrganization(
  org: {
    id: string;
    name: string;
    nameAr: string;
    email: string;
    phone: string;
    address: string;
    addressAr: string;
    logo: string | null;
    cityId: string;
    countryId: string;
    orgTypeId: string;
    planId: string | null;
    orgCollectCash: boolean;
    status: EntityStatus;
    cuttingDate: string | null;
    dueDuration: number | null;
    collectDate: string | null;
    city: { name: string; nameAr: string };
    country: { name: string; nameAr: string };
    orgType: { name: string; nameAr: string; code?: string | null };
    plan: { name: string; nameAr: string } | null;
  },
  globalSettings: SettingsFallback | null
) {
  return {
    id: org.id,
    name: org.name,
    nameAr: org.nameAr,
    email: org.email,
    phone: org.phone,
    address: org.address,
    addressAr: org.addressAr,
    logo: fileStorage.getPublicUrl(org.logo),
    cityId: org.cityId,
    cityName: org.city.name,
    cityNameAr: org.city.nameAr,
    countryId: org.countryId,
    countryName: org.country.name,
    countryNameAr: org.country.nameAr,
    orgTypeId: org.orgTypeId,
    orgTypeName: org.orgType.name,
    orgTypeNameAr: org.orgType.nameAr,
    // Contract v1.7: "aboneh" for an Aboneh organization, null for a school.
    orgTypeCode: org.orgType.code ?? null,
    planId: org.planId ?? null,
    planName: org.plan?.name ?? null,
    planNameAr: org.plan?.nameAr ?? null,
    orgCollectCash: org.orgCollectCash,
    status: org.status,
    cuttingDate: org.cuttingDate ?? globalSettings?.cuttingDate ?? null,
    dueDuration: org.dueDuration ?? globalSettings?.dueDuration ?? null,
    collectDate: org.collectDate ?? globalSettings?.collectDate ?? null,
  };
}

export async function validateOrgRelations(params: {
  cityId: string;
  countryId: string;
  orgTypeId?: string | undefined;
  planId?: string | null | undefined;
}) {
  const city = await organizationsRepository.findCityWithCountry(params.cityId);
  if (!city) {
    throw new BadRequestError("Validation failed", [
      { field: "cityId", message: "City not found" },
    ]);
  }
  if (city.countryId !== params.countryId) {
    throw new BadRequestError("Validation failed", [
      { field: "cityId", message: "City does not belong to the specified country" },
    ]);
  }

  if (params.orgTypeId !== undefined) {
    const orgType = await organizationsRepository.orgTypeExists(params.orgTypeId);
    if (!orgType) {
      throw new BadRequestError("Validation failed", [
        { field: "orgTypeId", message: "Organization type not found" },
      ]);
    }
    if (orgType.code === ABONEH_ORG_TYPE_CODE) {
      throw new BadRequestError("Validation failed", [
        { field: "orgTypeId", message: "Aboneh organizations are created on /aboneh" },
      ]);
    }
  }

  if (params.planId !== undefined && params.planId !== null) {
    const plan = await organizationsRepository.planExists(params.planId);
    if (!plan) {
      throw new BadRequestError("Validation failed", [
        { field: "planId", message: "Plan not found" },
      ]);
    }
  }
}

/** Super admin /organization/{id}: an Aboneh organization is not found here (§19). */
async function findSchool(id: string) {
  const org = await organizationsRepository.findById(id);
  if (!org || org.orgType?.code === ABONEH_ORG_TYPE_CODE) throw new NotFoundError("Organization not found");
  return org;
}

export const organizationsService = {
  async list(query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const status =
      query.status === "active" || query.status === "inActive"
        ? (query.status as EntityStatus)
        : undefined;
    const cityId = typeof query.cityId === "string" && query.cityId ? query.cityId : undefined;
    const orgTypeId =
      typeof query.orgTypeId === "string" && query.orgTypeId ? query.orgTypeId : undefined;

    const [{ items, total }, globalSettings] = await Promise.all([
      organizationsRepository.findMany({ skip, take: limit, search, status, cityId, orgTypeId }),
      organizationsRepository.findGlobalSettings(),
    ]);

    return buildPaginatedResult(
      items.map((org) => formatOrganization(org, globalSettings)),
      total,
      page,
      limit
    );
  },

  async getSchoolById(id: string) {
    await findSchool(id);
    return organizationsService.getById(id);
  },

  /** Any organization by its own id (also the dashboard profile). */
  async getById(id: string) {
    const [org, globalSettings] = await Promise.all([
      organizationsRepository.findById(id),
      organizationsRepository.findGlobalSettings(),
    ]);
    if (!org) throw new NotFoundError("Organization not found");
    return formatOrganization(org, globalSettings);
  },

  async create(input: CreateOrganizationInput) {
    if (await organizationsRepository.findEmailConflict(input.email)) {
      throw new ConflictError("Email already exists", [
        { field: "email", message: "Email already exists" },
      ]);
    }

    await validateOrgRelations({
      cityId: input.cityId,
      countryId: input.countryId,
      orgTypeId: input.orgTypeId,
      planId: input.planId,
    });

    const logoPath = input.logo
      ? await fileStorage.save("organizations", input.logo, "logo")
      : null;

    const hashedPassword = await bcrypt.hash(input.password, 10);

    try {
      const [created, globalSettings] = await Promise.all([
        organizationsRepository.create({
          name: input.name,
          nameAr: input.nameAr,
          email: input.email,
          phone: input.phone,
          address: input.address,
          addressAr: input.addressAr,
          password: hashedPassword,
          logo: logoPath,
          cityId: input.cityId,
          countryId: input.countryId,
          orgTypeId: input.orgTypeId,
          planId: input.planId ?? null,
          orgCollectCash: input.orgCollectCash,
          status: input.status,
          cuttingDate: input.cuttingDate ?? null,
          dueDuration: input.dueDuration ?? null,
          collectDate: input.collectDate ?? null,
        }),
        organizationsRepository.findGlobalSettings(),
      ]);

      return formatOrganization(created, globalSettings);
    } catch (err) {
      if (logoPath) {
        await fileStorage.delete(logoPath);
      }
      throw err;
    }
  },

  async update(id: string, input: UpdateOrganizationInput) {
    const existing = await findSchool(id);

    if (input.email !== undefined && input.email !== existing.email) {
      if (await organizationsRepository.findEmailConflict(input.email, id)) {
        throw new ConflictError("Email already exists", [
          { field: "email", message: "Email already exists" },
        ]);
      }
    }

    const nextCityId = input.cityId ?? existing.cityId;
    const nextCountryId = input.countryId ?? existing.countryId;

    await validateOrgRelations({
      cityId: nextCityId,
      countryId: nextCountryId,
      orgTypeId: input.orgTypeId,
      planId: input.planId,
    });

    const nextLogo = await replaceFileOnUpdate(
      "organizations",
      input.logo,
      existing.logo,
      "logo"
    );

    const updateData: Prisma.OrganizationUncheckedUpdateInput = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.nameAr !== undefined) updateData.nameAr = input.nameAr;
    if (input.email !== undefined) updateData.email = input.email;
    if (input.phone !== undefined) updateData.phone = input.phone;
    if (input.address !== undefined) updateData.address = input.address;
    if (input.addressAr !== undefined) updateData.addressAr = input.addressAr;
    if (input.password !== undefined) {
      updateData.password = await bcrypt.hash(input.password, 10);
    }
    if (input.logo !== undefined && input.logo !== null) {
      updateData.logo = nextLogo;
    }
    if (input.cityId !== undefined) updateData.cityId = input.cityId;
    if (input.countryId !== undefined) updateData.countryId = input.countryId;
    if (input.orgTypeId !== undefined) updateData.orgTypeId = input.orgTypeId;
    if (input.planId !== undefined) updateData.planId = input.planId;
    if (input.orgCollectCash !== undefined) updateData.orgCollectCash = input.orgCollectCash;
    if (input.status !== undefined) updateData.status = input.status;
    if (input.cuttingDate !== undefined) updateData.cuttingDate = input.cuttingDate;
    if (input.dueDuration !== undefined) updateData.dueDuration = input.dueDuration;
    if (input.collectDate !== undefined) updateData.collectDate = input.collectDate;

    const [updated, globalSettings] = await Promise.all([
      organizationsRepository.update(id, updateData),
      organizationsRepository.findGlobalSettings(),
    ]);

    // An organization that becomes inActive loses its live sockets (after the
    // update is saved; never fails the request).
    if (existing.status === "active" && updated.status !== "active") {
      disconnectOrganizationSockets(id);
    }

    return formatOrganization(updated, globalSettings);
  },

  async remove(id: string) {
    const existing = await findSchool(id);

    if (await organizationsRepository.isInUse(id)) {
      throw new ConflictError("Organization has related records and cannot be deleted");
    }

    await organizationsRepository.delete(id);
    if (existing.logo) {
      await fileStorage.delete(existing.logo);
    }
    return {};
  },
};
