import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { BadRequestError, NotFoundError } from "../../../src/core/errors/app-error";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { creditWalletFromPayment, walletsService } from "../../../src/modules/wallets/wallets.service";
import { walletChargeSchema } from "../../../src/modules/wallets/wallets.schema";
import { reconcile } from "../../../src/modules/ledger/reconcile";
import { prisma } from "../../../src/prisma/client";
import { setPaymobClient } from "../../../src/services/paymob/paymob-client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { FakeMoneyDb } from "../../helpers/fake-money-db";
import { money, seedFinance } from "../../helpers/finance-seed";
import { FakePaymob, integrationMethodRow, manualMethodRow } from "../../helpers/payment-fixtures";

const PNG = { fileName: "r.png", mimeType: "image/png", base64: "iVBORw0KGgo=" };

/** Contract v1.3 §9.2 + paymentMethodId support. */
describe("Parent wallet (contract v1.3 §9.2)", () => {
  let db: FakeFinanceDb;
  const wallet = (id: string) => money(db.t("Student").find((s) => s.id === id)!.walletBalance);

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
  });
  afterEach(() => {
    db.uninstall();
  });

  it("GET /wallet: linked child only (404 otherwise)", async () => {
    assert.deepEqual(await walletsService.get("par2", "s1"), { studentId: "s1", studentName: "Ahmed", walletBalance: 50 });
    await assert.rejects(() => walletsService.get("par1", "s2"), NotFoundError);
  });

  it("creditWalletFromPayment: credits wallet, writes charge row and audit; exact decimals", async () => {
    const res1 = await prisma.$transaction((tx) =>
      creditWalletFromPayment(
        tx,
        { id: "pay-1", parentId: "par1", studentId: "s1", amount: new Prisma.Decimal("0.10") },
        { panel: "parent", id: "par1" }
      )
    );
    const res2 = await prisma.$transaction((tx) =>
      creditWalletFromPayment(
        tx,
        { id: "pay-2", parentId: "par1", studentId: "s1", amount: new Prisma.Decimal("0.20") },
        { panel: "parent", id: "par1" }
      )
    );
    assert.equal(String(res1.row.amount), "0.1");
    assert.equal(String(res2.balance), "50.3");
    assert.equal(wallet("s1"), "50.30");
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("transactions: newest first, charge and purchase types, linked child only", async () => {
    const list = await walletsService.listTransactions("par1", { studentId: "s1" });
    assert.deepEqual(list.items.map((i) => [i.type, i.amount]), [["charge", 50]]);
    assert.equal(list.pagination.total, 1);
    await assert.rejects(() => walletsService.listTransactions("par3", { studentId: "s1" }), NotFoundError);
  });

  it("schema: amount > 0 with at most 2 decimals, paymentMethodId required, strict body", () => {
    const ok = { studentId: "s1", paymentMethodId: "pm-1" };
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 0 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 1.001 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 0.1 + 0.2 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 1, paymentReference: "r" }).success, false);
    assert.equal(walletChargeSchema.safeParse({ studentId: "s1", amount: 10 }).success, false);
    assert.equal(walletChargeSchema.safeParse({ ...ok, amount: 99.99 }).success, true);
  });
});

describe("Parent wallet charge with paymentMethodId", () => {
  let db: FakeMoneyDb;
  let gateway: FakePaymob;
  let saved: string[];
  let deleted: string[];

  before(() => {
    Object.assign(fileStorage, {
      save: async (folder: string) => {
        const p = `${folder}/file-${saved.length + 1}.png`;
        saved.push(p);
        return p;
      },
      delete: async (p: string | null | undefined) => {
        if (p) deleted.push(p);
      },
    });
  });

  after(() => {
    delete (fileStorage as unknown as Record<string, unknown>).save;
    delete (fileStorage as unknown as Record<string, unknown>).delete;
  });

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    db.parents.set("par-1", { id: "par-1", name: "Hassan Ali", phone: "+201222222222" });
    db.students.set("s1", { id: "s1", name: "Ahmed", walletBalance: new Prisma.Decimal("50.00") });
    db.links.push({ parentId: "par-1", studentId: "s1" });
    db.paymentMethods.set("pm-manual", manualMethodRow());
    db.paymentMethods.set("pm-card", integrationMethodRow());
    db.paymentMethods.set("pm-inactive", manualMethodRow("pm-inactive", { isActive: false }));
    gateway = new FakePaymob();
    setPaymobClient(gateway);
    saved = [];
    deleted = [];
  });

  afterEach(() => {
    db.restore();
    setPaymobClient(null);
  });

  it("manual method: creates pending wallet payment with receipt; 400 without receipt", async () => {
    await assert.rejects(
      () => walletsService.charge("par-1", { studentId: "s1", amount: 25, paymentMethodId: "pm-manual" }),
      BadRequestError
    );
    const r = await walletsService.charge("par-1", {
      studentId: "s1",
      amount: 25,
      paymentMethodId: "pm-manual",
      receipt: PNG,
    });
    assert.equal(r.status, "pending");
    assert.equal(r.amount, 25);
    assert.equal(r.studentId, "s1");
    assert.deepEqual(r.paymentMethod, { id: "pm-manual", name: "Bank transfer", type: "manual" });
    assert.match(String(r.receipt), /receipts\/file-1\.png$/);
    const p = db.payments.get(r.paymentId)!;
    assert.equal(p.purpose, "wallet");
    assert.equal(p.studentId, "s1");
    assert.equal(p.paymentMethodId, "pm-manual");
  });

  it("integration method: creates processing wallet payment and returns Paymob checkout; 400 with receipt", async () => {
    await assert.rejects(
      () => walletsService.charge("par-1", { studentId: "s1", amount: 50, paymentMethodId: "pm-card", receipt: PNG }),
      BadRequestError
    );
    const r = await walletsService.charge("par-1", {
      studentId: "s1",
      amount: 50,
      paymentMethodId: "pm-card",
      receipt: null,
    });
    assert.equal(r.status, "processing");
    assert.equal(r.receipt, null);
    assert.equal(r.amount, 50);
    assert.ok("checkout" in r && r.checkout.publicKey === "pk_test_example");
    assert.equal(gateway.intentions.length, 1);
    assert.equal(gateway.intentions[0]!.input.amountCents, 5000);
  });

  it("404 for unlinked child; 400 for missing/inactive paymentMethodId", async () => {
    await assert.rejects(
      () => walletsService.charge("par-1", { studentId: "s2", amount: 10, paymentMethodId: "pm-card" }),
      NotFoundError
    );
    await assert.rejects(
      () => walletsService.charge("par-1", { studentId: "s1", amount: 10, paymentMethodId: "pm-inactive", receipt: PNG }),
      BadRequestError
    );
    await assert.rejects(
      () => walletsService.charge("par-1", { studentId: "s1", amount: 10, paymentMethodId: "missing" }),
      BadRequestError
    );
  });
});
