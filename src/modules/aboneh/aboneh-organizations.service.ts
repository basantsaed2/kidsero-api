import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { ABONEH_ORG_TYPE_CODE } from "../../config/constants";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { disconnectOrganizationSockets } from "../../core/events/realtime-events";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { organizationsRepository } from "../organizations/organizations.repository";
import { validateOrgRelations } from "../organizations/organizations.service";
import { abonehOrganizationsRepository, AbonehRow } from "./aboneh-organizations.repository";
import { AbonehListQuery, CreateAbonehInput, UpdateAbonehInput } from "./aboneh-organizations.schema";

const notFound = () => new NotFoundError("Aboneh organization not found");

function format(org: AbonehRow) {
  return {
    id: org.id,
    name: org.name,
    nameAr: org.nameAr,
    email: org.email,
    phone: org.phone,
    address: org.address,
    addressAr: org.addressAr,
    cityId: org.cityId,
    cityName: org.city.name,
    cityNameAr: org.city.nameAr,
    countryId: org.countryId,
    countryName: org.country.name,
    countryNameAr: org.country.nameAr,
    status: org.status,
    orgTypeCode: ABONEH_ORG_TYPE_CODE,
    planId: null,
    billingModel: org.billingModel,
    fixedPeriod: org.fixedPeriod,
    fixedAmount: org.fixedAmount === null ? null : moneyToNumber(org.fixedAmount),
    percentage: org.percentage === null ? null : moneyToNumber(org.percentage),
    logo: fileStorage.getPublicUrl(org.logo),
  };
}

type BillingInput = Pick<UpdateAbonehInput, "billingModel" | "fixedPeriod" | "fixedAmount" | "percentage">;
type StoredBilling = Pick<AbonehRow, "billingModel" | "fixedPeriod" | "fixedAmount" | "percentage">;

/**
 * The billing columns after a create (no `current`) or an update. The fields of
 * the final model are required, those of the other model are refused (§19).
 */
export function resolveBilling(input: BillingInput, current?: StoredBilling) {
  const model = input.billingModel ?? current?.billingModel;
  if (!model) {
    throw new BadRequestError("Validation failed", [{ field: "billingModel", message: "billingModel is required" }]);
  }

  // undefined keeps the stored value; null clears it (and is then missing).
  const next = {
    fixedPeriod: input.fixedPeriod === undefined ? (current?.fixedPeriod ?? null) : input.fixedPeriod,
    fixedAmount: input.fixedAmount === undefined ? (current?.fixedAmount ?? null) : input.fixedAmount,
    percentage: input.percentage === undefined ? (current?.percentage ?? null) : input.percentage,
  };
  const own = model === "fixed" ? (["fixedPeriod", "fixedAmount"] as const) : (["percentage"] as const);
  const other = model === "fixed" ? (["percentage"] as const) : (["fixedPeriod", "fixedAmount"] as const);

  const errors = [
    ...own
      .filter((f) => next[f] === null)
      .map((field) => ({ field, message: `${field} is required when billingModel is ${model}` })),
    ...other
      .filter((f) => input[f] !== undefined && input[f] !== null)
      .map((field) => ({ field, message: `${field} is not allowed when billingModel is ${model}` })),
  ];
  if (errors.length > 0) throw new BadRequestError("Validation failed", errors);

  return model === "fixed"
    ? { billingModel: model, fixedPeriod: next.fixedPeriod, fixedAmount: toDecimal(next.fixedAmount!), percentage: null }
    : { billingModel: model, fixedPeriod: null, fixedAmount: null, percentage: toDecimal(next.percentage!) };
}

async function assertEmailFree(email: string, selfId?: string) {
  if (await organizationsRepository.findEmailConflict(email, selfId)) {
    throw new ConflictError("Email already exists", [{ field: "email", message: "Email already exists" }]);
  }
}

/** Super admin /aboneh (contract v1.7 §19). */
export const abonehOrganizationsService = {
  async list(query: AbonehListQuery) {
    const { page, limit, skip, search } = parsePagination(query as Record<string, unknown>);
    const where: Prisma.OrganizationWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.billingModel) where.billingModel = query.billingModel;
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { nameAr: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
      ];
    }
    const { items, total } = await abonehOrganizationsRepository.findMany(where, skip, limit);
    return buildPaginatedResult(items.map(format), total, page, limit);
  },

  async getById(id: string) {
    const org = await abonehOrganizationsRepository.findById(id);
    if (!org) throw notFound();
    return format(org);
  },

  async create(input: CreateAbonehInput) {
    const billing = resolveBilling(input);
    await assertEmailFree(input.email);
    await validateOrgRelations({ cityId: input.cityId, countryId: input.countryId });
    const orgTypeId = await abonehOrganizationsRepository.abonehTypeId();
    const password = await bcrypt.hash(input.password, 10);
    const logo = input.logo ? await fileStorage.save("organizations", input.logo, "logo") : null;
    try {
      return format(
        await abonehOrganizationsRepository.create({
          name: input.name,
          nameAr: input.nameAr,
          email: input.email,
          phone: input.phone,
          address: input.address,
          addressAr: input.addressAr,
          cityId: input.cityId,
          countryId: input.countryId,
          status: input.status,
          password,
          logo,
          orgTypeId,
          ...billing,
        })
      );
    } catch (err) {
      if (logo) await fileStorage.delete(logo);
      throw err;
    }
  },

  async update(id: string, input: UpdateAbonehInput) {
    const existing = await abonehOrganizationsRepository.findById(id);
    if (!existing) throw notFound();
    const billing = resolveBilling(input, existing);
    if (input.email !== undefined && input.email !== existing.email) await assertEmailFree(input.email, id);
    if (input.cityId !== undefined || input.countryId !== undefined) {
      await validateOrgRelations({
        cityId: input.cityId ?? existing.cityId,
        countryId: input.countryId ?? existing.countryId,
      });
    }

    const data: Prisma.OrganizationUncheckedUpdateInput = { ...billing };
    if (input.name !== undefined) data.name = input.name;
    if (input.nameAr !== undefined) data.nameAr = input.nameAr;
    if (input.email !== undefined) data.email = input.email;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.address !== undefined) data.address = input.address;
    if (input.addressAr !== undefined) data.addressAr = input.addressAr;
    if (input.cityId !== undefined) data.cityId = input.cityId;
    if (input.countryId !== undefined) data.countryId = input.countryId;
    if (input.status !== undefined) data.status = input.status;
    if (input.password !== undefined) data.password = await bcrypt.hash(input.password, 10);

    // §0.6: omitted or null keeps the logo; the old file goes only after the save.
    const newLogo = input.logo ? await fileStorage.save("organizations", input.logo, "logo") : null;
    if (newLogo) data.logo = newLogo;
    let updated: AbonehRow;
    try {
      updated = await abonehOrganizationsRepository.update(id, data);
    } catch (err) {
      if (newLogo) await fileStorage.delete(newLogo);
      throw err;
    }
    if (newLogo && existing.logo) await fileStorage.delete(existing.logo);
    if (existing.status === "active" && updated.status !== "active") disconnectOrganizationSockets(id);
    return format(updated);
  },

  async remove(id: string) {
    const existing = await abonehOrganizationsRepository.findById(id);
    if (!existing) throw notFound();
    if (await abonehOrganizationsRepository.isInUse(id)) {
      throw new ConflictError(
        "Aboneh organization has drivers, vehicles or accepted subscriptions and cannot be deleted"
      );
    }
    await abonehOrganizationsRepository.delete(id);
    if (existing.logo) await fileStorage.delete(existing.logo);
    return {};
  },
};
