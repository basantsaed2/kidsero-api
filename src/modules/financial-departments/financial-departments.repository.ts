import { Prisma } from "@prisma/client";
import { forTenant, prisma } from "../../prisma/client";

type Tx = Prisma.TransactionClient;

export const balanceSelect = {
  id: true,
  organizationId: true,
  isOutsource: true,
  availableBalance: true,
  pendingPayout: true,
} satisfies Prisma.FinancialDepartmentSelect;

/**
 * Organization panel (contract v1.3 §6.1) reads through forTenant. The balance
 * operations below are conditional updates run inside the caller's transaction:
 * a count of 0 means the condition did not hold and nothing changed.
 */
export const financialDepartmentsRepository = {
  async findMany(organizationId: string, opts: { skip: number; take: number; search?: string | undefined }) {
    const db = forTenant(organizationId);
    const where: Prisma.FinancialDepartmentWhereInput = {};
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
        { phone: { contains: opts.search } },
      ];
    }
    const [items, total] = await Promise.all([
      db.financialDepartment.findMany({ where, skip: opts.skip, take: opts.take, orderBy: { createdAt: "desc" } }),
      db.financialDepartment.count({ where }),
    ]);
    return { items, total };
  },

  findById(organizationId: string, id: string) {
    return forTenant(organizationId).financialDepartment.findFirst({ where: { id } });
  },

  findByPhone(phone: string) {
    return prisma.financialDepartment.findUnique({ where: { phone }, select: { id: true } });
  },

  countProducts(departmentId: string) {
    return prisma.product.count({ where: { departmentId } });
  },

  balances(db: Tx | typeof prisma, id: string) {
    return db.financialDepartment.findUnique({ where: { id }, select: balanceSelect });
  },

  /** availableBalance → pendingPayout, only when isOutsource matches and the balance covers it. */
  holdForPayout(tx: Tx, id: string, amount: Prisma.Decimal, isOutsource: boolean) {
    return tx.financialDepartment.updateMany({
      where: { id, isOutsource, availableBalance: { gte: amount } },
      data: { availableBalance: { decrement: amount }, pendingPayout: { increment: amount } },
    });
  },

  /** Approved payout: the amount leaves pendingPayout for good. */
  releaseApproved(tx: Tx, id: string, amount: Prisma.Decimal) {
    return tx.financialDepartment.updateMany({
      where: { id, pendingPayout: { gte: amount } },
      data: { pendingPayout: { decrement: amount } },
    });
  },

  /** Rejected payout: the amount returns to availableBalance. */
  releaseRejected(tx: Tx, id: string, amount: Prisma.Decimal) {
    return tx.financialDepartment.updateMany({
      where: { id, pendingPayout: { gte: amount } },
      data: { pendingPayout: { decrement: amount }, availableBalance: { increment: amount } },
    });
  },

  /** A bracelet sale credits the department. */
  addSale(tx: Tx, id: string, total: Prisma.Decimal) {
    return tx.financialDepartment.updateMany({
      where: { id },
      data: { availableBalance: { increment: total } },
    });
  },

  /** isOutsource may change only while no payout is pending (pendingPayout = 0). */
  setOutsourceIfNoPending(tx: Tx, organizationId: string, id: string, isOutsource: boolean) {
    return tx.financialDepartment.updateMany({
      where: { id, organizationId, pendingPayout: 0 },
      data: { isOutsource },
    });
  },

  update(tx: Tx, organizationId: string, id: string, data: Prisma.FinancialDepartmentUpdateManyMutationInput) {
    return tx.financialDepartment.updateMany({ where: { id, organizationId }, data });
  },

  /** Deletes only an empty department: no product, no balance, no pending payout. */
  deleteIfEmpty(tx: Tx, organizationId: string, id: string) {
    return tx.financialDepartment.deleteMany({
      where: { id, organizationId, availableBalance: 0, pendingPayout: 0, products: { none: {} } },
    });
  },
};
