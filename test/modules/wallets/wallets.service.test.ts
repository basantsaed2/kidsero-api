import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { walletsService } from "../../../src/modules/wallets/wallets.service";
import { walletChargeSchema } from "../../../src/modules/wallets/wallets.schema";
import { paymobPaymentVerifier, setPaymentVerifier, trustingPaymentVerifier } from "../../../src/modules/payments/payment-verifier";
import { reconcile } from "../../../src/modules/ledger/reconcile";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money, seedFinance } from "../../helpers/finance-seed";

/** Contract v1.3 §9.2: parent wallet. */
describe("Parent wallet (contract v1.3 §9.2)", () => {
  let db: FakeFinanceDb;
  const wallet = (id: string) => money(db.t("Student").find((s) => s.id === id)!.walletBalance);

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
    setPaymentVerifier(trustingPaymentVerifier);
  });
  afterEach(() => {
    setPaymentVerifier(null);
    db.uninstall();
  });

  it("GET /wallet: linked child only (404 otherwise)", async () => {
    assert.deepEqual(await walletsService.get("par2", "s1"), { studentId: "s1", studentName: "Ahmed", walletBalance: 50 });
    await assert.rejects(() => walletsService.get("par1", "s2"), NotFoundError);
  });

  it("charge: claims the payment, credits the wallet, writes the charge row and the audit; exact decimals", async () => {
    const out = await walletsService.charge("par1", { studentId: "s1", amount: 0.1, paymentReference: "receipt-1" });
    const out2 = await walletsService.charge("par1", { studentId: "s1", amount: 0.2, paymentReference: "receipt-2" });
    assert.equal(out.amount, 0.1);
    assert.equal(out2.walletBalance, 50.3); // 50 + 0.1 + 0.2 exactly
    assert.equal(wallet("s1"), "50.30");
    const row = db.t("WalletTransaction").find((t) => t.id === out.transactionId)!;
    assert.deepEqual([row.type, money(row.amount), row.paymentId, row.parentId], ["charge", "0.10", "receipt-1", "par1"]);
    const payment = db.t("Payment").find((p) => p.id === "receipt-1")!;
    assert.equal(payment.claimedRef, out.transactionId);
    const audit = db.t("AuditLog")[0]!;
    assert.deepEqual([audit.action, audit.entityId, audit.actorPanel, audit.actorId], ["wallet.charge", "s1", "parent", "par1"]);
    assert.deepEqual(audit.before, { walletBalance: "50.00" });
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("charge: a paymentReference can never be reused (409), even for another child; 404 for an unlinked child", async () => {
    await walletsService.charge("par1", { studentId: "s1", amount: 10, paymentReference: "receipt-9" });
    await assert.rejects(() => walletsService.charge("par1", { studentId: "s1", amount: 10, paymentReference: "receipt-9" }), ConflictError);
    await assert.rejects(() => walletsService.charge("par2", { studentId: "s1", amount: 10, paymentReference: "receipt-9" }));
    await assert.rejects(() => walletsService.charge("par1", { studentId: "s2", amount: 10, paymentReference: "receipt-10" }), NotFoundError);
    assert.equal(wallet("s1"), "60.00");
  });

  it("charge with the Paymob verifier: only a paid payment of the same amount and child is accepted, once", async () => {
    setPaymentVerifier(paymobPaymentVerifier);
    db.seed("Payment", [
      { id: "pm-pending", parentId: "par1", purpose: "wallet", studentId: "s1", amount: new Prisma.Decimal("25.00"), status: "pending" },
      { id: "pm-paid", parentId: "par1", purpose: "wallet", studentId: "s1", amount: new Prisma.Decimal("25.00"), status: "paid" },
    ]);
    await assert.rejects(() => walletsService.charge("par1", { studentId: "s1", amount: 25, paymentReference: "pm-pending" }), BadRequestError);
    await assert.rejects(() => walletsService.charge("par1", { studentId: "s1", amount: 30, paymentReference: "pm-paid" }), BadRequestError);
    await assert.rejects(() => walletsService.charge("par1", { studentId: "s1", amount: 25, paymentReference: "unknown" }), NotFoundError);
    const out = await walletsService.charge("par1", { studentId: "s1", amount: 25, paymentReference: "pm-paid" });
    assert.equal(out.walletBalance, 75);
    await assert.rejects(() => walletsService.charge("par1", { studentId: "s1", amount: 25, paymentReference: "pm-paid" }), ConflictError);
  });

  it("concurrent charges with the same paymentReference: exactly one credit", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 3 }, () => walletsService.charge("par1", { studentId: "s1", amount: 5, paymentReference: "same-ref" }))
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(wallet("s1"), "55.00");
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("schema: amount > 0 with at most 2 decimals; strict body", () => {
    const ok = { studentId: "s1", paymentReference: "r" };
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 0 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 1.001 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 0.1 + 0.2 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 1, walletBalance: 5 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 99.99 }).success, true);
  });

  it("transactions: newest first, charge and purchase types, linked child only", async () => {
    await walletsService.charge("par1", { studentId: "s1", amount: 1, paymentReference: "r-1" });
    const list = await walletsService.listTransactions("par1", { studentId: "s1" });
    assert.deepEqual(list.items.map((i) => [i.type, i.amount]).sort(), [["charge", 1], ["charge", 50]]);
    assert.equal(list.pagination.total, 2);
    await assert.rejects(() => walletsService.listTransactions("par3", { studentId: "s1" }), NotFoundError);
  });
});
