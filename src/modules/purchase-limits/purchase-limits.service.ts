import { Prisma } from "@prisma/client";
import { NotFoundError } from "../../core/errors/app-error";
import { createdAtRange } from "../../core/utils/date-range";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { parentsRepository } from "../parents/parents.repository";
import { purchasesRepository } from "../purchases/purchases.repository";
import { getTodayDate } from "../trips/trip-dates";
import { purchaseLimitsRepository } from "./purchase-limits.repository";
import { SetPurchaseLimitInput } from "./purchase-limits.schema";

/** Σ accepted purchases of the student today (APP_TIMEZONE day). */
export function spentToday(db: Prisma.TransactionClient | typeof prisma, studentId: string): Promise<Prisma.Decimal> {
  const today = getTodayDate();
  return purchasesRepository.spentInRange(db, studentId, createdAtRange(today, today)!);
}

/** { dailyLimit, spentToday, remaining }; remaining is negative when the limit was lowered below today's spending. */
export function dailyLimitStatus(limit: Prisma.Decimal | null, spent: Prisma.Decimal) {
  return {
    dailyLimit: limit === null ? null : moneyToNumber(limit),
    spentToday: moneyToNumber(spent),
    remaining: limit === null ? null : moneyToNumber(new Prisma.Decimal(limit).sub(spent)),
  };
}

/**
 * Daily purchase limit . One limit per student, shared by
 * the linked parents. The Pro gate is the route's requireProPlan("financial").
 */
export const purchaseLimitsService = {
  async get(parentId: string, studentId: string) {
    if (!(await parentsRepository.isLinked(parentId, studentId))) throw new NotFoundError("Student not found");
    const student = await purchaseLimitsRepository.find(studentId);
    if (!student) throw new NotFoundError("Student not found");
    return { studentId, ...dailyLimitStatus(student.dailyPurchaseLimit, await spentToday(prisma, studentId)) };
  },

  async set(parentId: string, input: SetPurchaseLimitInput) {
    if (!(await parentsRepository.isLinked(parentId, input.studentId))) throw new NotFoundError("Student not found");
    await purchaseLimitsRepository.set(input.studentId, input.dailyLimit === null ? null : toDecimal(input.dailyLimit));
    return purchaseLimitsService.get(parentId, input.studentId);
  },
};
