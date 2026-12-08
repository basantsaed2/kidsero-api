import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { prisma } from "../../prisma/client";
import { financialDepartmentsRepository } from "./financial-departments.repository";
import { formatFinancialDepartment } from "./financial-departments.format";
import { CreateFinancialDepartmentInput, UpdateFinancialDepartmentInput } from "./financial-departments.schema";

export const PHONE_TAKEN_MESSAGE = "Phone number already exists";
export const OUTSOURCE_LOCKED_MESSAGE = "isOutsource cannot change while a payout is pending";

const phoneConflict = () => new ConflictError(PHONE_TAKEN_MESSAGE, [{ field: "phone", message: PHONE_TAKEN_MESSAGE }]);

function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/** Organization panel: /api/organization/financial-departments (contract v1.3 §6.1). */
export const financialDepartmentsService = {
  async list(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await financialDepartmentsRepository.findMany(organizationId, { skip, take: limit, search });
    return buildPaginatedResult(items.map(formatFinancialDepartment), total, page, limit);
  },

  async getById(organizationId: string, id: string) {
    const d = await financialDepartmentsRepository.findById(organizationId, id);
    if (!d) throw new NotFoundError("Financial department not found");
    return formatFinancialDepartment(d);
  },

  async create(organizationId: string, input: CreateFinancialDepartmentInput) {
    if (await financialDepartmentsRepository.findByPhone(input.phone)) throw phoneConflict();

    const logo = input.logo ? await fileStorage.save("financial-departments", input.logo, "logo") : null;
    try {
      const password = await bcrypt.hash(input.password, 10);
      const created = await prisma.financialDepartment.create({
        data: {
          organizationId,
          name: input.name,
          nameAr: input.nameAr,
          phone: input.phone,
          password,
          isOutsource: input.isOutsource,
          logo,
        },
      });
      return formatFinancialDepartment(created);
    } catch (err) {
      if (logo) await fileStorage.delete(logo);
      if (isUniqueViolation(err)) throw phoneConflict();
      throw err;
    }
  },

  /**
   * PUT: password optional (hashed); isOutsource may change only while the
   * department has no pending payout (conditional update on pendingPayout = 0,
   * so a payout requested at the same moment cannot slip in) → else 409.
   */
  async update(organizationId: string, id: string, input: UpdateFinancialDepartmentInput) {
    const existing = await financialDepartmentsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Financial department not found");

    if (input.phone !== undefined && input.phone !== existing.phone) {
      const other = await financialDepartmentsRepository.findByPhone(input.phone);
      if (other && other.id !== id) throw phoneConflict();
    }
    const changesOutsource = input.isOutsource !== undefined && input.isOutsource !== existing.isOutsource;
    if (changesOutsource && !existing.pendingPayout.isZero()) throw new ConflictError(OUTSOURCE_LOCKED_MESSAGE);

    const data: Prisma.FinancialDepartmentUpdateManyMutationInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.nameAr !== undefined) data.nameAr = input.nameAr;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.password !== undefined) data.password = await bcrypt.hash(input.password, 10);

    const newLogo = input.logo ? await fileStorage.save("financial-departments", input.logo, "logo") : null;
    if (newLogo) data.logo = newLogo;

    try {
      await prisma.$transaction(async (tx) => {
        if (changesOutsource) {
          const res = await financialDepartmentsRepository.setOutsourceIfNoPending(tx, organizationId, id, input.isOutsource!);
          if (res.count !== 1) throw new ConflictError(OUTSOURCE_LOCKED_MESSAGE);
        }
        if (Object.keys(data).length > 0) {
          const res = await financialDepartmentsRepository.update(tx, organizationId, id, data);
          if (res.count !== 1) throw new NotFoundError("Financial department not found");
        }
      });
    } catch (err) {
      if (newLogo) await fileStorage.delete(newLogo);
      if (isUniqueViolation(err)) throw phoneConflict();
      throw err;
    }
    if (newLogo && existing.logo) await fileStorage.delete(existing.logo);

    return financialDepartmentsService.getById(organizationId, id);
  },

  /** DELETE: 409 while the department has products, a balance above 0 or a pending payout. */
  async remove(organizationId: string, id: string) {
    const existing = await financialDepartmentsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Financial department not found");
    if ((await financialDepartmentsRepository.countProducts(id)) > 0) {
      throw new ConflictError("Financial department has products and cannot be deleted");
    }
    if (!existing.availableBalance.isZero() || !existing.pendingPayout.isZero()) {
      throw new ConflictError("Financial department has a balance or a pending payout and cannot be deleted");
    }
    const res = await prisma.$transaction((tx) => financialDepartmentsRepository.deleteIfEmpty(tx, organizationId, id));
    if (res.count !== 1) throw new ConflictError("Financial department changed, please retry");
    if (existing.logo) await fileStorage.delete(existing.logo);
    return {};
  },
};
