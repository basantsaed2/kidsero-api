import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { reconcile } from "../../../src/modules/ledger/reconcile";
import { payoutsService } from "../../../src/modules/payouts/payouts.service";
import { purchasesService } from "../../../src/modules/purchases/purchases.service";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { seedFinance } from "../../helpers/finance-seed";

/** scripts/reconcile.ts: read-only, lists every mismatch with ids. */
describe("Reconciliation (npm run reconcile)", () => {
  let db: FakeFinanceDb;

  beforeEach(async () => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
    await purchasesService.pay({ panel: "financial", id: "dIn" }, "dIn", "oA", {
      studentCode: "STU-0001",
      items: [{ productId: "pJuice", variationId: "vLarge", quantity: 2 }],
    });
    const p = await payoutsService.request({ panel: "organization", id: "oA" }, "dIn", { amount: 10 }, "organization");
    await payoutsService.reject({ panel: "superadmin", id: "sa" }, p.id, "no");
    await payoutsService.request({ panel: "organization", id: "oA" }, "dIn", { amount: 5 }, "organization");
  });
  afterEach(() => db.uninstall());

  it("a consistent database has no mismatch", async () => {
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("deliberately corrupted balances are reported with their ids, and nothing is fixed", async () => {
    const s1 = db.t("Student").find((s) => s.id === "s1")!;
    const dIn = db.t("FinancialDepartment").find((d) => d.id === "dIn")!;
    s1.walletBalance = new Prisma.Decimal("999.99");
    dIn.pendingPayout = new Prisma.Decimal("0.00");
    const before = JSON.stringify(db.tables);

    const out = await reconcile(prisma);
    assert.deepEqual(out, [
      { entityType: "financial_department", id: "dIn", check: "pendingPayout = Σ pending payouts", expected: "5.00", actual: "0.00" },
      { entityType: "student", id: "s1", check: "walletBalance = Σ charge − Σ purchase", expected: "20.00", actual: "999.99" },
    ]);
    assert.equal(JSON.stringify(db.tables), before, "read-only");
  });

  it("a missing ledger row and a negative balance are reported", async () => {
    db.tables.DepartmentTransaction = db.t("DepartmentTransaction").filter((t) => t.type !== "payoutRejected");
    db.t("Student").find((s) => s.id === "s2")!.walletBalance = new Prisma.Decimal("-1.00");
    const checks = (await reconcile(prisma)).map((m) => `${m.entityType}:${m.check}`);
    assert.ok(checks.includes("financial_department:availableBalance = Σ department_transactions"));
    assert.ok(checks.includes("payout:payoutRejected = amount when rejected"));
    assert.ok(checks.includes("student:walletBalance >= 0"));
  });
});
