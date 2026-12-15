import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

export const purchaseLimitsRepository = {
  find(studentId: string) {
    return prisma.student.findUnique({ where: { id: studentId }, select: { id: true, dailyPurchaseLimit: true } });
  },

  set(studentId: string, dailyPurchaseLimit: Prisma.Decimal | null) {
    return prisma.student.updateMany({ where: { id: studentId }, data: { dailyPurchaseLimit } });
  },
};
