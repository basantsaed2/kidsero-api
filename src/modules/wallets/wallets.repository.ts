import { Prisma } from "@prisma/client";
import { MAX_MONEY } from "../../core/utils/money";
import { prisma } from "../../prisma/client";

type Tx = Prisma.TransactionClient;

export const walletsRepository = {
  findStudent(studentId: string) {
    return prisma.student.findUnique({ where: { id: studentId }, select: { id: true, name: true, walletBalance: true } });
  },

  /** Conditional credit: the balance stays within DECIMAL(12,2). */
  credit(tx: Tx, studentId: string, amount: Prisma.Decimal) {
    return tx.student.updateMany({
      where: { id: studentId, walletBalance: { lte: new Prisma.Decimal(MAX_MONEY).sub(amount) } },
      data: { walletBalance: { increment: amount } },
    });
  },

  balance(tx: Tx, studentId: string) {
    return tx.student.findUnique({ where: { id: studentId }, select: { walletBalance: true } });
  },
};
