import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { createdAtRange } from "../../core/utils/date-range";
import { fileStorage } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { moneyToNumber } from "../../core/utils/money";
import { forDepartment, prisma } from "../../prisma/client";
import { catalogRepository } from "../catalog/catalog.repository";
import { formatDepartmentWallet, formatFinancialUser } from "../financial-departments/financial-departments.format";
import { financialDepartmentsRepository } from "../financial-departments/financial-departments.repository";
import { PHONE_TAKEN_MESSAGE } from "../financial-departments/financial-departments.service";
import { ledgerRepository } from "../ledger/ledger.repository";
import { purchasesService } from "../purchases/purchases.service";
import { financialAppRepository } from "./financial-app.repository";
import { DepartmentTransactionsQuery, FinancialProfileUpdateInput } from "./financial-app.schema";

const phoneConflict = () => new ConflictError(PHONE_TAKEN_MESSAGE, [{ field: "phone", message: PHONE_TAKEN_MESSAGE }]);

/** Financial department app (contract v1.3 Part 8). departmentId always comes from the JWT. */
export const financialAppService = {
  async getProfile(departmentId: string) {
    const d = await financialAppRepository.findProfile(departmentId);
    if (!d) throw new NotFoundError("Financial department not found");
    return formatFinancialUser(d);
  },

  /** PUT /profile: name, nameAr, phone, password, logo. isOutsource is owned by the organization. */
  async updateProfile(departmentId: string, input: FinancialProfileUpdateInput) {
    const existing = await financialAppRepository.findProfile(departmentId);
    if (!existing) throw new NotFoundError("Financial department not found");
    if (input.phone !== undefined && input.phone !== existing.phone) {
      const other = await financialAppRepository.findByPhone(input.phone);
      if (other && other.id !== departmentId) throw phoneConflict();
    }
    const data: { name?: string; nameAr?: string; phone?: string; password?: string; logo?: string } = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.nameAr !== undefined) data.nameAr = input.nameAr;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.password !== undefined) data.password = await bcrypt.hash(input.password, 10);
    const newLogo = input.logo ? await fileStorage.save("financial-departments", input.logo, "logo") : null;
    if (newLogo) data.logo = newLogo;
    try {
      const updated = await financialAppRepository.updateProfile(departmentId, data);
      if (newLogo && existing.logo) await fileStorage.delete(existing.logo);
      return formatFinancialUser(updated);
    } catch (err) {
      if (newLogo) await fileStorage.delete(newLogo);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw phoneConflict();
      throw err;
    }
  },

  /** GET /dashboard (§8.2): range sales + current balances and catalog counts. */
  async dashboard(departmentId: string, startDate: string, endDate: string) {
    const [sales, balances, [productsCount, categoriesCount]] = await Promise.all([
      purchasesService.salesSummary(departmentId, startDate, endDate),
      financialDepartmentsRepository.balances(prisma, departmentId),
      catalogRepository.countForDashboard(departmentId),
    ]);
    if (!balances) throw new NotFoundError("Financial department not found");
    return { ...sales, ...formatDepartmentWallet(balances), productsCount, categoriesCount };
  },

  /** GET /wallet (§8.6). */
  async wallet(departmentId: string) {
    const balances = await financialDepartmentsRepository.balances(prisma, departmentId);
    if (!balances) throw new NotFoundError("Financial department not found");
    return formatDepartmentWallet(balances);
  },

  /** GET /wallet/transactions (§8.6). amount is signed: payoutHold is negative. */
  async transactions(departmentId: string, query: DepartmentTransactionsQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const createdAt = createdAtRange(query.startDate, query.endDate);
    const { items, total } = await ledgerRepository.listDepartmentTransactions(
      forDepartment(departmentId),
      createdAt ? { createdAt } : {},
      skip,
      limit
    );
    return buildPaginatedResult(
      items.map((t) => ({ id: t.id, type: t.type, amount: moneyToNumber(t.amount), referenceId: t.referenceId, createdAt: t.createdAt })),
      total,
      page,
      limit
    );
  },
};
