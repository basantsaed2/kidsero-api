import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../../src/core/errors/app-error";
import { purchasesService, STUDENT_CODE_NOT_FOUND_MESSAGE } from "../../../src/modules/purchases/purchases.service";
import { braceletSchema, paySchema } from "../../../src/modules/purchases/purchases.schema";
import { reconcile } from "../../../src/modules/ledger/reconcile";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money, seedFinance } from "../../helpers/finance-seed";

/** Contract v1.3 §8.5: POST /api/financial/pay. */
describe("Bracelet payment by studentCode (contract v1.3 §8.5, v1.5 §14A.2)", () => {
  let db: FakeFinanceDb;
  const actor = { panel: "financial" as const, id: "dIn" };
  const pay = (items: Array<{ productId: string; variationId: string; quantity: number }>, code = "STU-0001", dept = "dIn", org = "oA") =>
    purchasesService.pay({ panel: "financial", id: dept }, dept, org, { studentCode: code, items });

  const student = (id: string) => db.t("Student").find((s) => s.id === id)!;
  const dept = (id: string) => db.t("FinancialDepartment").find((d) => d.id === id)!;

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
  });
  afterEach(() => db.uninstall());

  it("charges the wallet, credits the department, snapshots the lines and writes both ledgers + audit in one go", async () => {
    const out = await pay([
      { productId: "pJuice", variationId: "vSmall", quantity: 3 },
      { productId: "pChips", variationId: "vChips", quantity: 1 },
    ]);
    // 3 × 10.10 + 7.25 = 37.55 exactly (no float drift)
    assert.equal(out.total, 37.55);
    assert.equal(out.studentWalletBalance, 12.45);
    assert.equal(out.status, "accepted");
    assert.deepEqual(out.student, { id: "s1", name: "Ahmed", studentCode: "STU-0001", studentImage: null });
    assert.deepEqual(out.items[0], {
      productId: "pJuice",
      variationId: "vSmall",
      productName: "Juice",
      productNameAr: "عصير",
      variationName: "Small",
      variationNameAr: "صغير",
      quantity: 3,
      unitPrice: 10.1,
      lineTotal: 30.3,
    });
    assert.equal(money(student("s1").walletBalance), "12.45");
    assert.equal(money(dept("dIn").availableBalance), "37.55");

    const [sale] = db.t("DepartmentTransaction");
    assert.equal(sale!.type, "sale");
    assert.equal(money(sale!.amount), "37.55");
    assert.equal(sale!.referenceId, out.id);
    const wtx = db.t("WalletTransaction").find((w) => w.type === "purchase");
    assert.deepEqual([wtx!.type, money(wtx!.amount), wtx!.purchaseId], ["purchase", "37.55", out.id]);

    const audit = db.t("AuditLog").map((a) => [a.action, a.entityId, a.actorPanel, a.actorId]);
    assert.deepEqual(audit, [
      ["wallet.purchase", "s1", "financial", "dIn"],
      ["department.sale", "dIn", "financial", "dIn"],
    ]);
    assert.deepEqual(db.t("AuditLog")[0]!.before, { walletBalance: "50.00" });

    // Later catalog edits never change a past purchase (snapshot).
    db.t("ProductVariation").find((v) => v.id === "vSmall")!.price = money(99);
    db.t("Product").find((p) => p.id === "pJuice")!.name = "Renamed";
    const item = db.t("PurchaseItem").find((i) => i.variationId === "vSmall")!;
    assert.deepEqual([item.productName, money(item.unitPrice), item.categoryName], ["Juice", "10.10", "Drinks"]);

    assert.deepEqual(await reconcile(prisma), []);
  });

  it("v1.5 body: studentCode is required; the old braceletNfcId key is rejected (strict)", () => {
    const items = [{ productId: "pJuice", variationId: "vSmall", quantity: 1 }];
    assert.ok(paySchema.safeParse({ studentCode: " STU-0001 ", items }).success);
    const old = paySchema.safeParse({ braceletNfcId: "NFC-1", items });
    assert.equal(old.success, false);
    const fields = old.success ? [] : old.error.issues.map((i) => (i.path.length ? i.path.join(".") : (i as { keys?: string[] }).keys?.join())).sort();
    assert.deepEqual(fields, ["braceletNfcId", "studentCode"]);
  });

  it("the student found by studentCode pays (the code is trimmed)", async () => {
    const body = paySchema.parse({ studentCode: "  STU-0001  ", items: [{ productId: "pJuice", variationId: "vSmall", quantity: 1 }] });
    const out = await purchasesService.pay({ panel: "financial", id: "dIn" }, "dIn", "oA", body);
    assert.equal(out.student.id, "s1");
    assert.equal(out.student.studentCode, "STU-0001");
  });

  it("scan: the bracelet owner with the photo; nothing is charged or stored", async () => {
    student("s1").studentImage = "students/s1.jpg";
    const out = await purchasesService.scan("oA", braceletSchema.parse({ studentCode: " STU-0001 " }));
    assert.deepEqual(out, {
      student: { id: "s1", name: "Ahmed", studentCode: "STU-0001", studentImage: fileStorage.getPublicUrl("students/s1.jpg") },
    });
    assert.equal(money(student("s1").walletBalance), "50.00");
    assert.equal(db.t("Purchase").length, 0);
    assert.equal(braceletSchema.safeParse({ studentCode: "STU-0001", items: [] }).success, false);
  });

  it("scan: 404 for an unknown code or another organization; 403 without a Pro plan", async () => {
    for (const studentCode of ["STU-9404", "STU-0003"]) {
      await assert.rejects(() => purchasesService.scan("oA", { studentCode }), NotFoundError);
    }
    await assert.rejects(
      () => purchasesService.scan("oA", { studentCode: "STU-0002" }),
      (e: unknown) => e instanceof ForbiddenError && e.message === "Pro plan required"
    );
  });

  it("reject: every linked parent is notified (with a push per device); no money moves and no purchase is stored", async () => {
    db.seed("ParentDevice", [{ parentId: "par1", token: "tok-1", platform: "android", language: "ar" }]);
    assert.deepEqual(await purchasesService.rejectBracelet("oA", { studentCode: "STU-0001" }), {});
    const rows = db.t("ParentNotification");
    assert.deepEqual(rows.map((n) => n.parentId).sort(), ["par1", "par2"]);
    for (const n of rows) {
      assert.deepEqual([n.alertType, n.studentId, n.tripId, n.runId, n.pickupPointId, n.referenceId], ["braceletUsedByOther", "s1", null, null, null, null]);
    }
    assert.deepEqual(db.t("ParentPushDelivery").map((d) => d.parentId), ["par1"]);
    assert.equal(money(student("s1").walletBalance), "50.00");
    assert.equal(db.t("Purchase").length, 0);
  });

  it("reject: accepted without a linked parent or a Pro plan; 404 for another organization", async () => {
    await purchasesService.rejectBracelet("oA", { studentCode: "STU-0002" });
    assert.equal(db.t("ParentNotification").length, 1);
    db.seed("Student", [{ id: "s9", organizationId: "oA", name: "Nobody", studentCode: "STU-0009" }]);
    assert.deepEqual(await purchasesService.rejectBracelet("oA", { studentCode: "STU-0009" }), {});
    assert.equal(db.t("ParentNotification").length, 1);
    await assert.rejects(() => purchasesService.rejectBracelet("oA", { studentCode: "STU-0003" }), NotFoundError);
  });

  it("404 when the studentCode is unknown or the student is in another organization", async () => {
    await assert.rejects(
      () => pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }], "STU-9404"),
      (e: unknown) => e instanceof NotFoundError && e.message === STUDENT_CODE_NOT_FOUND_MESSAGE
    );
    await assert.rejects(() => pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }], "STU-0003"), NotFoundError);
  });

  it("403 Pro plan required when no linked parent has an active financial plan; one Pro parent is enough", async () => {
    await assert.rejects(
      () => pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }], "STU-0002"),
      (e: unknown) => e instanceof ForbiddenError && e.message === "Pro plan required"
    );
    // s1 has par1 (Pro) and par2 (free): allowed.
    await pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }]);
    // An ended subscription does not count.
    db.t("ParentSubscription").find((s) => s.parentId === "par1")!.endDate = "2020-01-01";
    await assert.rejects(() => pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }]), ForbiddenError);
  });

  it("403 Purchase blocked for a blocked product or category (any linked parent's block)", async () => {
    db.seed("PurchaseBlock", [{ parentId: "par2", studentId: "s1", productId: "pChips", targetKey: "product:pChips" }]);
    await assert.rejects(
      () => pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }, { productId: "pChips", variationId: "vChips", quantity: 1 }]),
      (e: unknown) => e instanceof ForbiddenError && e.message === "Purchase blocked"
    );
    db.seed("PurchaseBlock", [{ parentId: "par1", studentId: "s1", categoryId: "cDrinks", targetKey: "category:cDrinks" }]);
    await assert.rejects(() => pay([{ productId: "pJuice", variationId: "vLarge", quantity: 1 }]), ForbiddenError);
    assert.equal(money(student("s1").walletBalance), "50.00");
  });

  it("400 for an inactive variation, a variation of another product, an inactive product or another department's product", async () => {
    const cases = [
      { productId: "pJuice", variationId: "vOff", quantity: 1 },
      { productId: "pJuice", variationId: "vChips", quantity: 1 },
      { productId: "pOff", variationId: "vPOff", quantity: 1 },
      { productId: "pB", variationId: "vB", quantity: 1 },
    ];
    for (const item of cases) {
      await assert.rejects(() => pay([item]), BadRequestError, JSON.stringify(item));
    }
    assert.equal(db.t("Purchase").length, 0);
  });

  it("400 Insufficient balance and nothing changes", async () => {
    await assert.rejects(
      () => pay([{ productId: "pJuice", variationId: "vLarge", quantity: 4 }]), // 60.00 > 50.00
      (e: unknown) => e instanceof BadRequestError && e.message === "Insufficient balance"
    );
    assert.equal(money(student("s1").walletBalance), "50.00");
    assert.equal(money(dept("dIn").availableBalance), "0.00");
    assert.deepEqual(db.t("Purchase").map((p) => [p.status, p.rejectReason, money(p.total)]), [["rejected", "Insufficient balance", "60.00"]]);
    assert.equal(db.t("AuditLog").length, 0);
    assert.equal(db.t("WalletTransaction").filter((w) => w.type === "purchase").length, 0);
    // 50.20 against 50.00 fails by one piaster...
    await assert.rejects(
      () => pay([{ productId: "pJuice", variationId: "vLarge", quantity: 2 }, { productId: "pJuice", variationId: "vSmall", quantity: 2 }]),
      BadRequestError
    );
    // ...and exactly the balance is allowed (wallet ends at 0.00).
    const out = await pay([{ productId: "pJuice", variationId: "vLarge", quantity: 2 }, { productId: "pJuice", variationId: "vSmall", quantity: 1 }, { productId: "pChips", variationId: "vChips", quantity: 1 }]);
    assert.equal(out.total, 47.35);
    const last = await pay([{ productId: "pJuice", variationId: "vSmall", quantity: 0 + 1 }]).catch((e) => e);
    assert.ok(last instanceof BadRequestError, "2.65 left < 10.10");
    assert.equal(money(student("s1").walletBalance), "2.65");
  });

  it("two concurrent payments can never overdraw the wallet (conditional decrement)", async () => {
    // Wallet 50.00; two payments of 30.00 at the same time: exactly one succeeds.
    const results = await Promise.allSettled([
      pay([{ productId: "pJuice", variationId: "vLarge", quantity: 2 }]),
      pay([{ productId: "pJuice", variationId: "vLarge", quantity: 2 }]),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(failed.reason instanceof BadRequestError);
    assert.equal(failed.reason.message, "Insufficient balance");
    assert.equal(money(student("s1").walletBalance), "20.00");
    assert.equal(money(dept("dIn").availableBalance), "30.00");
    assert.deepEqual(db.t("Purchase").map((p) => p.status).sort(), ["accepted", "rejected"]);
    assert.equal(db.t("DepartmentTransaction").length, 1);
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("many concurrent payments: the wallet ends at exactly balance − Σ successful totals, never below 0", async () => {
    // 10 × 7.25 = 72.50 requested against 50.00 → 6 succeed (43.50), 4 fail.
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => pay([{ productId: "pChips", variationId: "vChips", quantity: 1 }]))
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    assert.equal(ok, 6);
    assert.equal(money(student("s1").walletBalance), "6.50");
    assert.equal(money(dept("dIn").availableBalance), "43.50");
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("a failure late in the transaction (audit write) rolls everything back", async () => {
    db.failOn = "auditLog.createMany";
    await assert.rejects(() => pay([{ productId: "pJuice", variationId: "vSmall", quantity: 1 }]));
    assert.equal(money(student("s1").walletBalance), "50.00");
    assert.equal(money(dept("dIn").availableBalance), "0.00");
    assert.equal(db.t("Purchase").length + db.t("PurchaseItem").length + db.t("DepartmentTransaction").length, 0);
    assert.equal(db.rollbacks, 1);
  });

  it("isolation: a department can only sell its own products to students of its organization", async () => {
    // dB (oB) cannot charge s1 (oA) even with its own product.
    await assert.rejects(() => pay([{ productId: "pB", variationId: "vB", quantity: 1 }], "STU-0001", "dB", "oB"), NotFoundError);
    const out = await pay([{ productId: "pB", variationId: "vB", quantity: 1 }], "STU-0003", "dB", "oB");
    assert.equal(out.studentWalletBalance, 16);
    void actor;
  });
});
