import { DepartmentTransactionType, Prisma, WalletTransactionType } from "@prisma/client";
import { prisma } from "../../prisma/client";
import type { DepartmentPrismaClient } from "../../prisma/department-scope";

type Tx = Prisma.TransactionClient;

/**
 * Ledgers (contract v1.3 §8.6 / §9.2). Rows are only written inside the
 * transaction that changes the balance they explain.
 * - department_transactions.amount is signed (sale +, payoutHold −, payoutRejected +)
 * - wallet_transactions.amount is always > 0 (charge adds, purchase removes)
 */
export const ledgerRepository = {
  addDepartmentTransaction(
    tx: Tx,
    data: { departmentId: string; type: DepartmentTransactionType; amount: Prisma.Decimal; referenceId: string }
  ) {
    return tx.departmentTransaction.create({ data });
  },

  addWalletTransaction(
    tx: Tx,
    data: {
      studentId: string;
      type: WalletTransactionType;
      amount: Prisma.Decimal;
      paymentId?: string | null;
      purchaseId?: string | null;
      parentId?: string | null;
      id?: string;
    }
  ) {
    return tx.walletTransaction.create({ data });
  },

  async listDepartmentTransactions(
    db: DepartmentPrismaClient,
    where: Prisma.DepartmentTransactionWhereInput,
    skip: number,
    take: number
  ) {
    const [items, total] = await Promise.all([
      db.departmentTransaction.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take }),
      db.departmentTransaction.count({ where }),
    ]);
    return { items, total };
  },

  async listWalletTransactions(where: Prisma.WalletTransactionWhereInput, skip: number, take: number) {
    const [items, total] = await Promise.all([
      prisma.walletTransaction.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take }),
      prisma.walletTransaction.count({ where }),
    ]);
    return { items, total };
  },
};
