import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import type { DepartmentPrismaClient } from "../../prisma/department-scope";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma | DepartmentPrismaClient;

export const payoutInclude = {
  department: {
    select: {
      id: true,
      name: true,
      nameAr: true,
      isOutsource: true,
      organization: { select: { id: true, name: true, nameAr: true } },
    },
  },
} satisfies Prisma.PayoutInclude;

export type PayoutWithDepartment = Prisma.PayoutGetPayload<{ include: typeof payoutInclude }>;

export const payoutsRepository = {
  async list(db: Db, where: Prisma.PayoutWhereInput, skip: number, take: number) {
    const [items, total] = await Promise.all([
      (db as typeof prisma).payout.findMany({ where, include: payoutInclude, orderBy: { createdAt: "desc" }, skip, take }),
      (db as typeof prisma).payout.count({ where }),
    ]);
    return { items: items as PayoutWithDepartment[], total };
  },

  findById(db: Db, id: string) {
    return (db as typeof prisma).payout.findUnique({ where: { id }, include: payoutInclude }) as Promise<PayoutWithDepartment | null>;
  },

  create(tx: Tx, data: Prisma.PayoutUncheckedCreateInput) {
    return tx.payout.create({ data, include: payoutInclude });
  },

  /** First decision wins: the update only matches a pending payout. */
  decide(tx: Tx, id: string, data: Prisma.PayoutUncheckedUpdateManyInput) {
    return tx.payout.updateMany({ where: { id, status: "pending" }, data });
  },
};
