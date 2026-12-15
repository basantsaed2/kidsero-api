import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AppError, NotFoundError } from "../../../src/core/errors/app-error";
import { reconcile } from "../../../src/modules/ledger/reconcile";
import { purchaseLimitsService } from "../../../src/modules/purchase-limits/purchase-limits.service";
import { setPurchaseLimitSchema } from "../../../src/modules/purchase-limits/purchase-limits.schema";
import { purchasesService } from "../../../src/modules/purchases/purchases.service";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money, seedFinance } from "../../helpers/finance-seed";

describe("Daily purchase limit (contract v1.6 §17)", () => {
  let db: FakeFinanceDb;
  const pay = (quantity: number, variationId = "vSmall") =>
    purchasesService.pay({ panel: "financial", id: "dIn" }, "dIn", "oA", {
      studentCode: "STU-0001",
      items: [{ productId: "pJuice", variationId, quantity }],
    });
  const wallet = () => money(db.t("Student").find((s) => s.id === "s1")!.walletBalance);
  const rejected = () => db.t("Purchase").filter((p) => p.status === "rejected");

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
  });
  afterEach(() => db.uninstall());

  it("no limit: dailyLimit and remaining are null, spentToday is returned; another parent's child → 404", async () => {
    await pay(1);
    assert.deepEqual(await purchaseLimitsService.get("par1", "s1"), { studentId: "s1", dailyLimit: null, spentToday: 10.1, remaining: null });
    await assert.rejects(() => purchaseLimitsService.get("par1", "s2"), NotFoundError);
    await assert.rejects(() => purchaseLimitsService.set("par1", { studentId: "s2", dailyLimit: 5 }), NotFoundError);
  });

  it("schema: > 0 with at most 2 decimals, or null; a missing key or 0 is refused", () => {
    for (const dailyLimit of [50, 0.01, null]) assert.ok(setPurchaseLimitSchema.safeParse({ studentId: "s1", dailyLimit }).success);
    for (const dailyLimit of [0, -1, 1.001, "50", undefined]) {
      assert.equal(setPurchaseLimitSchema.safeParse({ studentId: "s1", dailyLimit }).success, false, String(dailyLimit));
    }
  });

  it("a sale up to exactly the limit passes; above it → 400 with data, no money moves, a rejected purchase is stored", async () => {
    await purchaseLimitsService.set("par1", { studentId: "s1", dailyLimit: 20.2 });
    await pay(1);
    await pay(1);
    await assert.rejects(
      () => pay(1),
      (e: unknown) => {
        assert.ok(e instanceof AppError);
        assert.deepEqual(
          [e.statusCode, e.message, e.errors, e.data],
          [400, "Daily limit exceeded", [{ field: "items", message: "Daily limit exceeded" }], { dailyLimit: 20.2, spentToday: 20.2, remaining: 0 }]
        );
        return true;
      }
    );
    assert.equal(wallet(), "29.80");
    assert.deepEqual(rejected().map((p) => [p.rejectReason, money(p.total)]), [["Daily limit exceeded", "10.10"]]);
    // A rejected purchase counts neither in spentToday nor in the ledger check.
    assert.equal((await purchaseLimitsService.get("par1", "s1")).spentToday, 20.2);
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("the limit is checked before the balance", async () => {
    await purchaseLimitsService.set("par1", { studentId: "s1", dailyLimit: 5 });
    await assert.rejects(() => pay(10, "vLarge"), /Daily limit exceeded/);
  });

  it("yesterday's purchases do not count; null removes the limit; lowering it can make remaining negative", async () => {
    await pay(2);
    db.t("Purchase")[0]!.createdAt = new Date(Date.now() - 48 * 3600 * 1000);
    await purchaseLimitsService.set("par1", { studentId: "s1", dailyLimit: 15 });
    assert.equal((await purchaseLimitsService.get("par1", "s1")).spentToday, 0);
    await pay(1);
    assert.equal((await purchaseLimitsService.set("par2", { studentId: "s1", dailyLimit: 10 })).remaining, -0.1);
    await assert.rejects(() => pay(1), /Daily limit exceeded/);
    await purchaseLimitsService.set("par1", { studentId: "s1", dailyLimit: null });
    await pay(1);
  });

  it("concurrent sales can never pass the limit together", async () => {
    await purchaseLimitsService.set("par1", { studentId: "s1", dailyLimit: 25 });
    const results = await Promise.allSettled([pay(1), pay(1), pay(1), pay(1)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
    assert.equal(wallet(), "29.80");
    assert.equal(rejected().length, 2);
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("a blocked sale is stored as rejected; items that cannot be priced are not", async () => {
    db.seed("PurchaseBlock", [{ parentId: "par1", studentId: "s1", productId: "pJuice", targetKey: "product:pJuice" }]);
    await assert.rejects(() => pay(1), /Purchase blocked/);
    await assert.rejects(() => pay(1, "vOff"), /Purchase blocked/);
    assert.deepEqual(rejected().map((p) => p.rejectReason), ["Purchase blocked"]);
    assert.equal(wallet(), "50.00");
  });

  it("failing to store the rejection never changes the answer", async () => {
    const run = (prisma as unknown as { $transaction: (fn: (tx: object) => unknown) => Promise<unknown> }).$transaction.bind(prisma);
    let calls = 0;
    Object.defineProperty(prisma, "$transaction", {
      configurable: true,
      value: (fn: (tx: object) => unknown) => (++calls === 2 ? Promise.reject(new Error("db down")) : run(fn)),
    });
    await assert.rejects(() => pay(10, "vLarge"), /Insufficient balance/);
    assert.equal(calls, 2);
    assert.equal(rejected().length, 0);
  });

  it("the parent history shows status and rejectReason; the department report counts accepted sales only", async () => {
    await pay(1);
    await assert.rejects(() => pay(10, "vLarge"));
    const list = await purchasesService.listForStudent({ studentId: "s1" });
    assert.deepEqual(
      list.items.map((p) => [p.status, p.rejectReason, p.total]).sort(),
      [["accepted", null, 10.1], ["rejected", "Insufficient balance", 150]]
    );
    assert.deepEqual(await purchasesService.salesSummary("dIn", "2020-01-01", "2999-12-31"), { salesTotal: 10.1, ordersCount: 1 });
  });
});
