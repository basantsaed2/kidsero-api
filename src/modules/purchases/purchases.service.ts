import { Prisma } from "@prisma/client";
import { AppError, BadRequestError, ForbiddenError, NotFoundError } from "../../core/errors/app-error";
import { IdempotencyHandle, runIdempotent } from "../../core/middlewares/idempotency.middleware";
import { PRO_PLAN_REQUIRED_MESSAGE } from "../../core/middlewares/pro-plan.middleware";
import { createdAtRange } from "../../core/utils/date-range";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { createStudentNotifications, findLinkedParents } from "../../services/notifications/parent-notifications";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { AuditActor, auditRepository } from "../audit/audit.repository";
import { financialDepartmentsRepository } from "../financial-departments/financial-departments.repository";
import { ledgerRepository } from "../ledger/ledger.repository";
import { dailyLimitStatus, spentToday } from "../purchase-limits/purchase-limits.service";
import { subscriptionsService } from "../subscriptions/subscriptions.service";
import { PurchaseWithItems, purchasesRepository } from "./purchases.repository";
import { BraceletInput, ParentPurchasesQuery, PayInput } from "./purchases.schema";

export const PURCHASE_BLOCKED_MESSAGE = "Purchase blocked";
export const INSUFFICIENT_BALANCE_MESSAGE = "Insufficient balance";
export const DAILY_LIMIT_MESSAGE = "Daily limit exceeded";
/** unknown studentCode, or the student is not in this organization. */
export const STUDENT_CODE_NOT_FOUND_MESSAGE = "Student not found";

const itemOut = (i: PurchaseWithItems["items"][number]) => ({
  productName: i.productName,
  productNameAr: i.productNameAr,
  variationName: i.variationName,
  variationNameAr: i.variationNameAr,
  quantity: i.quantity,
  unitPrice: moneyToNumber(i.unitPrice),
  lineTotal: moneyToNumber(i.lineTotal),
});

/** The bracelet owner, with the photo the cashier compares (contract §8.5). */
const braceletStudent = (s: { id: string; name: string; studentCode: string; studentImage: string | null }) => ({
  id: s.id,
  name: s.name,
  studentCode: s.studentCode,
  studentImage: fileStorage.getPublicUrl(s.studentImage),
});

/** POST /api/financial/pay response (contract §8.5). */
export function formatPayResult(p: PurchaseWithItems, studentWalletBalance: Prisma.Decimal) {
  return {
    id: p.id,
    status: p.status,
    student: braceletStudent(p.student),
    items: p.items.map((i) => ({ productId: i.productId, variationId: i.variationId, ...itemOut(i) })),
    total: moneyToNumber(p.total),
    studentWalletBalance: moneyToNumber(studentWalletBalance),
    createdAt: p.createdAt,
  };
}

/** GET /api/parents/purchases item (contract v1.3 §9.5; status and rejectReason: v1.6 §17). */
export function formatParentPurchase(p: PurchaseWithItems) {
  return {
    id: p.id,
    studentId: p.student.id,
    studentName: p.student.name,
    status: p.status,
    rejectReason: p.rejectReason ?? null,
    department: { id: p.department.id, name: p.department.name, nameAr: p.department.nameAr },
    items: p.items.map(itemOut),
    total: moneyToNumber(p.total),
    createdAt: p.createdAt,
  };
}

type PurchaseLine = Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput;

/**
 * A refused sale that the contract keeps in the purchase history (v1.6 §17).
 * Thrown inside the payment transaction, which rolls back (no money moves and
 * the Idempotency-Key stays unused); the rejected row is then written apart.
 */
class RejectedSale extends Error {
  constructor(
    readonly reply: AppError,
    readonly sale: { studentId: string; total: Prisma.Decimal; lines: PurchaseLine[] }
  ) {
    super(reply.message);
  }
}

/** The answer never depends on this write: a failure is logged only. */
async function storeRejection(departmentId: string, { reply, sale }: RejectedSale) {
  try {
    await prisma.$transaction((tx) =>
      purchasesRepository.create(
        tx,
        { departmentId, studentId: sale.studentId, total: sale.total, status: "rejected", rejectReason: reply.message },
        sale.lines
      )
    );
  } catch (err) {
    console.error(`[purchases] could not store a rejected purchase: ${err instanceof Error ? err.message : "error"}`);
  }
}

const invalidItems = (message: string) => new BadRequestError(message, [{ field: "items", message }]);

export const purchasesService = {
  /**
   * POST /api/financial/pay/scan: who the bracelet belongs to. Reads only. The
   * rules that need items (blocks, daily limit, balance) are checked by /pay.
   */
  async scan(organizationId: string, input: BraceletInput) {
    const student = await purchasesRepository.findStudentByCode(prisma, input.studentCode, organizationId);
    if (!student) throw new NotFoundError(STUDENT_CODE_NOT_FOUND_MESSAGE);
    if (!(await subscriptionsService.anyLinkedParentHasFeature(student.id, "financial"))) {
      throw new ForbiddenError(PRO_PLAN_REQUIRED_MESSAGE);
    }
    return { student: braceletStudent(student) };
  },

  /**
   * POST /api/financial/pay/reject: the person is not the child in the photo.
   * No money and no purchase; every linked parent is notified (no Pro check).
   */
  async rejectBracelet(organizationId: string, input: BraceletInput) {
    const student = await purchasesRepository.findStudentByCode(prisma, input.studentCode, organizationId);
    if (!student) throw new NotFoundError(STUDENT_CODE_NOT_FOUND_MESSAGE);
    const notified = await prisma.$transaction(async (tx) =>
      createStudentNotifications(
        tx,
        [{ studentId: student.id, alertType: "braceletUsedByOther", runId: null, tripId: null, pickupPointId: null, referenceId: null }],
        await findLinkedParents(tx, [student.id])
      )
    );
    if (notified > 0) kickPushDispatch();
    return {};
  },

  /**
   * POST /api/financial/pay (contract v1.3 §8.5). ONE transaction:
   * studentCode (404, v1.5) → Pro plan of a linked parent (403) → blocks (403) →
   * product / variation checks (400) → daily limit (400, v1.6 §17) → conditional wallet debit
   * (walletBalance >= total, else 400 "Insufficient balance") → department
   * credit → purchase with snapshots → sale + purchase ledger rows → audit →
   * stored idempotent response. Two concurrent payments can never overdraw the
   * wallet: the second debit's condition fails and it rolls back. They cannot
   * pass the daily limit together either: the student row is locked first.
   * A sale refused by a block, the daily limit or the balance is stored as a
   * rejected purchase.
   */
  async pay(actor: AuditActor, departmentId: string, organizationId: string, input: PayInput, idempotency?: IdempotencyHandle) {
    const sell = async (tx: Prisma.TransactionClient) => {
      await purchasesRepository.lockStudentByCode(tx, input.studentCode);
      return runIdempotent(tx, idempotency, 201, async () => {
        const student = await purchasesRepository.findStudentByCode(tx, input.studentCode, organizationId);
        if (!student) throw new NotFoundError(STUDENT_CODE_NOT_FOUND_MESSAGE);

        if (!(await subscriptionsService.anyLinkedParentHasFeature(student.id, "financial", tx))) {
          throw new ForbiddenError(PRO_PLAN_REQUIRED_MESSAGE);
        }

        const productIds = [...new Set(input.items.map((i) => i.productId))];
        const products = await purchasesRepository.findProductsForSale(tx, departmentId, productIds);
        const byId = new Map(products.map((p) => [p.id, p]));
        const categoryIds = [...new Set(products.map((p) => p.categoryId))];
        const blocked = (await purchasesRepository.findMatchingBlock(tx, student.id, productIds, categoryIds)) !== null;

        let total = new Prisma.Decimal(0);
        const buildLine = (item: PayInput["items"][number], position: number): PurchaseLine => {
          const product = byId.get(item.productId);
          if (!product) throw invalidItems("Product not found in this department");
          if (!product.isActive) throw invalidItems("Product is inactive");
          const variation = product.variations.find((v) => v.id === item.variationId);
          if (!variation) throw invalidItems("Variation is not part of the product");
          if (!variation.isActive) throw invalidItems("Variation is inactive");
          const lineTotal = variation.price.mul(item.quantity);
          total = total.add(lineTotal);
          return {
            position,
            productId: product.id,
            variationId: variation.id,
            categoryId: product.categoryId,
            categoryName: product.category.name,
            categoryNameAr: product.category.nameAr,
            productName: product.name,
            productNameAr: product.nameAr,
            variationName: variation.name,
            variationNameAr: variation.nameAr,
            quantity: item.quantity,
            unitPrice: variation.price,
            lineTotal,
          };
        };
        let lines: PurchaseLine[];
        try {
          lines = input.items.map(buildLine);
          if (total.greaterThan("9999999999.99")) throw invalidItems("Total is too large");
        } catch (err) {
          // The block is checked first (403); items that cannot be priced cannot be stored.
          if (blocked) throw new ForbiddenError(PURCHASE_BLOCKED_MESSAGE);
          throw err;
        }
        const reject = (reply: AppError) => new RejectedSale(reply, { studentId: student.id, total, lines });

        if (blocked) throw reject(new ForbiddenError(PURCHASE_BLOCKED_MESSAGE));

        if (student.dailyPurchaseLimit !== null) {
          const spent = await spentToday(tx, student.id);
          if (spent.add(total).gt(student.dailyPurchaseLimit)) {
            throw reject(
              new BadRequestError(
                DAILY_LIMIT_MESSAGE,
                [{ field: "items", message: DAILY_LIMIT_MESSAGE }],
                dailyLimitStatus(student.dailyPurchaseLimit, spent)
              )
            );
          }
        }

        const debit = await purchasesRepository.debitWallet(tx, student.id, organizationId, total);
        if (debit.count !== 1) {
          throw reject(
            new BadRequestError(INSUFFICIENT_BALANCE_MESSAGE, [{ field: "items", message: INSUFFICIENT_BALANCE_MESSAGE }])
          );
        }
        const credit = await financialDepartmentsRepository.addSale(tx, departmentId, total);
        if (credit.count !== 1) throw new NotFoundError("Financial department not found");

        const purchase = await purchasesRepository.create(tx, { departmentId, studentId: student.id, total }, lines);
        await ledgerRepository.addDepartmentTransaction(tx, { departmentId, type: "sale", amount: total, referenceId: purchase.id });
        await ledgerRepository.addWalletTransaction(tx, { studentId: student.id, type: "purchase", amount: total, purchaseId: purchase.id });

        const wallet = (await purchasesRepository.walletBalance(tx, student.id))!.walletBalance;
        const dept = (await financialDepartmentsRepository.balances(tx, departmentId))!;
        await auditRepository.write(tx, actor, [
          {
            action: "wallet.purchase",
            entityType: "student",
            entityId: student.id,
            before: { walletBalance: wallet.add(total) },
            after: { walletBalance: wallet, purchaseId: purchase.id, total },
          },
          {
            action: "department.sale",
            entityType: "financial_department",
            entityId: departmentId,
            before: { availableBalance: dept.availableBalance.sub(total) },
            after: { availableBalance: dept.availableBalance, purchaseId: purchase.id, total },
          },
        ]);
        return formatPayResult(purchase, wallet);
      });
    };

    try {
      return await prisma.$transaction(sell);
    } catch (err) {
      if (!(err instanceof RejectedSale)) throw err;
      await storeRejection(departmentId, err);
      throw err.reply;
    }
  },

  /** GET /api/parents/purchases (contract v1.3 §9.5); the link is checked by the caller. */
  async listForStudent(query: ParentPurchasesQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await purchasesRepository.listForStudent(
      query.studentId,
      createdAtRange(query.startDate, query.endDate),
      skip,
      limit
    );
    return buildPaginatedResult(items.map(formatParentPurchase), total, page, limit);
  },

  /** salesTotal / ordersCount of a department for an APP_TIMEZONE date range. */
  async salesSummary(departmentId: string, startDate: string, endDate: string) {
    const agg = await purchasesRepository.salesSummary(departmentId, createdAtRange(startDate, endDate)!);
    return { salesTotal: moneyToNumber(agg._sum.total ?? 0), ordersCount: agg._count._all };
  },

  /** GET /api/financial/reports (contract v1.3 §8.7). */
  async report(departmentId: string, startDate: string, endDate: string) {
    const range = createdAtRange(startDate, endDate)!;
    const [summary, byCat, byVar] = await Promise.all([
      purchasesService.salesSummary(departmentId, startDate, endDate),
      purchasesRepository.itemsByCategory(departmentId, range),
      purchasesRepository.itemsByVariation(departmentId, range),
    ]);
    const names = await purchasesRepository.namesFor(
      departmentId,
      byCat.map((c) => c.categoryId),
      byVar.map((v) => v.variationId)
    );
    const cats = new Map(names.categories.map((c) => [c.id, c]));
    const snaps = new Map(names.snapshots.map((s) => [s.categoryId, s]));
    const vars = new Map(names.variations.map((v) => [v.id, v]));
    const byTotal = (a: { total: number }, b: { total: number }) => b.total - a.total;

    return {
      totalSales: summary.salesTotal,
      ordersCount: summary.ordersCount,
      byCategory: byCat
        .map((c) => {
          const cur = cats.get(c.categoryId);
          const snap = snaps.get(c.categoryId);
          return {
            categoryId: c.categoryId,
            name: cur?.name ?? snap?.categoryName ?? null,
            nameAr: cur?.nameAr ?? snap?.categoryNameAr ?? null,
            quantity: c._sum.quantity ?? 0,
            total: moneyToNumber(c._sum.lineTotal ?? 0),
          };
        })
        .sort(byTotal),
      byProduct: byVar
        .map((v) => {
          const cur = vars.get(v.variationId);
          return {
            productId: v.productId,
            name: cur?.product.name ?? null,
            nameAr: cur?.product.nameAr ?? null,
            variationId: v.variationId,
            variationName: cur?.name ?? null,
            variationNameAr: cur?.nameAr ?? null,
            quantity: v._sum.quantity ?? 0,
            total: moneyToNumber(v._sum.lineTotal ?? 0),
          };
        })
        .sort(byTotal),
    };
  },
};
