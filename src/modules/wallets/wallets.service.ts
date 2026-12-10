import { randomUUID } from "node:crypto";
import { Payment, Prisma } from "@prisma/client";
import { BadRequestError, NotFoundError } from "../../core/errors/app-error";
import { IdempotencyHandle, runIdempotent } from "../../core/middlewares/idempotency.middleware";
import { createdAtRange } from "../../core/utils/date-range";
import { fileStorage, isAllowedImageMime } from "../../core/utils/file-storage";
import { MAX_MONEY, moneyToNumber, toDecimal } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { prisma } from "../../prisma/client";
import { auditRepository } from "../audit/audit.repository";
import { ledgerRepository } from "../ledger/ledger.repository";
import { parentPaymentsRepository } from "../parent-payments/parent-payments.repository";
import { parentsRepository } from "../parents/parents.repository";
import { paymentMethodsRepository } from "../payment-methods/payment-methods.repository";
import { gatewayCredentials } from "../payment-methods/payment-methods.service";
import { startGatewayPayment } from "../payments/gateway";
import { walletsRepository } from "./wallets.repository";
import { WalletChargeInput, WalletTransactionsQuery } from "./wallets.schema";

async function assertLinked(parentId: string, studentId: string) {
  if (!(await parentsRepository.isLinked(parentId, studentId))) throw new NotFoundError("Student not found");
}

const methodError = () =>
  new BadRequestError("Validation failed", [{ field: "paymentMethodId", message: "Payment method not found or inactive" }]);

/**
 * Credits a student's wallet from a completed wallet payment inside `tx`,
 * creating the WalletTransaction and AuditLog entries.
 */
export async function creditWalletFromPayment(
  tx: Prisma.TransactionClient,
  payment: { id: string; parentId: string; studentId: string; amount: Prisma.Decimal },
  actor: { panel: "parent" | "superadmin"; id: string },
  transactionId: string = randomUUID()
) {
  const credited = await walletsRepository.credit(tx, payment.studentId, payment.amount);
  if (credited.count !== 1) {
    throw new BadRequestError("Wallet balance would exceed the maximum", [{ field: "amount", message: "Amount is too large" }]);
  }
  const row = await ledgerRepository.addWalletTransaction(tx, {
    id: transactionId,
    studentId: payment.studentId,
    type: "charge",
    amount: payment.amount,
    paymentId: payment.id,
    parentId: payment.parentId,
  });
  const balance = (await walletsRepository.balance(tx, payment.studentId))!.walletBalance;
  await auditRepository.write(tx, actor, [
    {
      action: "wallet.charge",
      entityType: "student",
      entityId: payment.studentId,
      before: { walletBalance: balance.sub(payment.amount) },
      after: { walletBalance: balance, walletTransactionId: row.id, paymentId: payment.id, amount: payment.amount },
    },
  ]);
  return { row, balance };
}

/** Parent wallet (contract v1.3 §9.2 + paymentMethodId support). The Pro gate is the route's requireProPlan("financial"). */
export const walletsService = {
  async get(parentId: string, studentId: string) {
    await assertLinked(parentId, studentId);
    const s = await walletsRepository.findStudent(studentId);
    if (!s) throw new NotFoundError("Student not found");
    return { studentId: s.id, studentName: s.name, walletBalance: moneyToNumber(s.walletBalance) };
  },

  /**
   * POST /wallet/charge: initiates a wallet charge using a payment method
   * (manual with receipt → pending for superadmin approval, or integration →
   * processing with Paymob checkout; callback credits the wallet).
   */
  async charge(parentId: string, input: WalletChargeInput, idempotency?: IdempotencyHandle) {
    await assertLinked(parentId, input.studentId);

    const method = await paymentMethodsRepository.findById(input.paymentMethodId);
    if (!method || !method.isActive) throw methodError();
    if (method.type === "manual" && !input.receipt) {
      throw new BadRequestError("Validation failed", [{ field: "receipt", message: "receipt is required for a manual payment method" }]);
    }
    if (method.type === "integration" && input.receipt) {
      throw new BadRequestError("Validation failed", [{ field: "receipt", message: "receipt is not allowed for an integration payment method" }]);
    }
    if (input.receipt && !isAllowedImageMime(input.receipt.mimeType)) {
      throw new BadRequestError("Validation failed", [{ field: "receipt", message: "receipt must be an image (jpeg, jpg, png)" }]);
    }

    const parent = await prisma.parent.findUnique({ where: { id: parentId }, select: { id: true, name: true, phone: true } });
    if (!parent) throw new NotFoundError("Parent not found");

    const student = await walletsRepository.findStudent(input.studentId);
    if (!student) throw new NotFoundError("Student not found");

    const amount = toDecimal(input.amount);
    if (new Prisma.Decimal(student.walletBalance).add(amount).gt(new Prisma.Decimal(MAX_MONEY))) {
      throw new BadRequestError("Wallet balance would exceed the maximum", [{ field: "amount", message: "Amount is too large" }]);
    }

    const creds = method.type === "integration" ? gatewayCredentials(method) : null;
    const receiptPath = method.type === "manual" && input.receipt ? await fileStorage.save("receipts", input.receipt, "receipt") : null;

    let payment: Payment;
    try {
      payment = await prisma.$transaction((tx) =>
        runIdempotent(tx, idempotency, 201, async () =>
          parentPaymentsRepository.create(tx, {
            parentId,
            purpose: "wallet",
            parentPlanId: null,
            studentId: input.studentId,
            amount,
            currency: "EGP",
            status: method.type === "manual" ? "pending" : "processing",
            paymentMethodId: method.id,
            receipt: receiptPath,
          })
        )
      );
    } catch (err) {
      if (receiptPath) await fileStorage.delete(receiptPath);
      throw err;
    }

    const baseResponse = {
      paymentId: payment.id,
      studentId: input.studentId,
      status: payment.status,
      amount: moneyToNumber(payment.amount),
      paymentMethod: { id: method.id, name: method.name, type: method.type },
      receipt: method.type === "manual" ? fileStorage.getPublicUrl(payment.receipt) : null,
    };

    if (!creds) return baseResponse;
    const checkout = await startGatewayPayment(creds, payment, parent, "Kidsero wallet charge");
    return { ...baseResponse, checkout };
  },

  async listTransactions(parentId: string, query: WalletTransactionsQuery) {
    await assertLinked(parentId, query.studentId);
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const createdAt = createdAtRange(query.startDate, query.endDate);
    const { items, total } = await ledgerRepository.listWalletTransactions(
      { studentId: query.studentId, ...(createdAt ? { createdAt } : {}) },
      skip,
      limit
    );
    return buildPaginatedResult(
      items.map((t) => ({ id: t.id, type: t.type, amount: moneyToNumber(t.amount), createdAt: t.createdAt })),
      total,
      page,
      limit
    );
  },
};
