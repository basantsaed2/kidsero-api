import { randomUUID } from "node:crypto";
import { BadRequestError, NotFoundError } from "../../core/errors/app-error";
import { IdempotencyHandle, runIdempotent } from "../../core/middlewares/idempotency.middleware";
import { createdAtRange } from "../../core/utils/date-range";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { auditRepository } from "../audit/audit.repository";
import { ledgerRepository } from "../ledger/ledger.repository";
import { parentsRepository } from "../parents/parents.repository";
import { getPaymentVerifier } from "../payments/payment-verifier";
import { walletsRepository } from "./wallets.repository";
import { WalletChargeInput, WalletTransactionsQuery } from "./wallets.schema";

async function assertLinked(parentId: string, studentId: string) {
  if (!(await parentsRepository.isLinked(parentId, studentId))) throw new NotFoundError("Student not found");
}

/** Parent wallet (contract v1.3 §9.2). The Pro gate is the route's requireProPlan("financial"). */
export const walletsService = {
  async get(parentId: string, studentId: string) {
    await assertLinked(parentId, studentId);
    const s = await walletsRepository.findStudent(studentId);
    if (!s) throw new NotFoundError("Student not found");
    return { studentId: s.id, studentName: s.name, walletBalance: moneyToNumber(s.walletBalance) };
  },

  /**
   * POST /wallet/charge. ONE transaction: verify and claim the payment
   * (paymentReference can never be reused) → credit the wallet → charge ledger
   * row → audit → stored idempotent response.
   */
  async charge(parentId: string, input: WalletChargeInput, idempotency?: IdempotencyHandle) {
    await assertLinked(parentId, input.studentId);
    const amount = toDecimal(input.amount);
    const verifier = getPaymentVerifier();

    return prisma.$transaction((tx) =>
      runIdempotent(tx, idempotency, 201, async () => {
        const transactionId = randomUUID();
        const payment = await verifier.verifyAndClaim(tx, {
          reference: input.paymentReference,
          parentId,
          purpose: "wallet",
          amount,
          parentPlanId: null,
          studentId: input.studentId,
          claimedRef: transactionId,
        });

        const credited = await walletsRepository.credit(tx, input.studentId, amount);
        if (credited.count !== 1) {
          throw new BadRequestError("Wallet balance would exceed the maximum", [{ field: "amount", message: "Amount is too large" }]);
        }
        const row = await ledgerRepository.addWalletTransaction(tx, {
          id: transactionId,
          studentId: input.studentId,
          type: "charge",
          amount,
          paymentId: payment.paymentId,
          parentId,
        });
        const balance = (await walletsRepository.balance(tx, input.studentId))!.walletBalance;
        await auditRepository.write(tx, { panel: "parent", id: parentId }, [
          {
            action: "wallet.charge",
            entityType: "student",
            entityId: input.studentId,
            before: { walletBalance: balance.sub(amount) },
            after: { walletBalance: balance, walletTransactionId: row.id, paymentId: payment.paymentId, amount },
          },
        ]);
        return {
          transactionId: row.id,
          studentId: input.studentId,
          amount: moneyToNumber(amount),
          walletBalance: moneyToNumber(balance),
          createdAt: row.createdAt,
        };
      })
    );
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
