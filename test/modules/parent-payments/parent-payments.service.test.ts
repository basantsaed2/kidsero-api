import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { parentPaymentsService } from "../../../src/modules/parent-payments/parent-payments.service";
import { rejectParentPaymentSchema, subscribeSchema } from "../../../src/modules/parent-payments/parent-payments.schema";
import { subscriptionsService } from "../../../src/modules/subscriptions/subscriptions.service";
import { addDays, getTodayDate } from "../../../src/modules/trips/trip-dates";
import { setPaymobClient } from "../../../src/services/paymob/paymob-client";
import { FakeMoneyDb } from "../../helpers/fake-money-db";
import {
  FakePaymob,
  GATEWAY_HMAC,
  GATEWAY_SECRET_KEY,
  integrationMethodRow,
  manualMethodRow,
  PRO_PLAN,
} from "../../helpers/payment-fixtures";

const statusOf = (err: unknown) => (err instanceof AppError ? err.statusCode : undefined);

async function expectError(p: Promise<unknown>, status: number, field?: string, message?: RegExp) {
  await assert.rejects(p, (err: unknown) => {
    assert.equal(statusOf(err), status, String(err));
    if (field) assert.ok((err as AppError).errors.some((e) => e.field === field), JSON.stringify((err as AppError).errors));
    if (message) assert.match((err as Error).message, message);
    return true;
  });
}

const PNG = { fileName: "r.png", mimeType: "image/png", base64: "iVBORw0KGgo=" };

describe("Parent plan payments (contract v1.4 §11.5)", () => {
  let db: FakeMoneyDb;
  let gateway: FakePaymob;
  let saved: string[];
  let deleted: string[];
  const today = getTodayDate();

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
    db.plans.set("pp1", { ...PRO_PLAN });
    db.parents.set("par-1", { id: "par-1", name: "Hassan Ali", phone: "+201222222222" });
    db.parents.set("par-2", { id: "par-2", name: "Mona", phone: "+202" });
    db.paymentMethods.set("pm-manual", manualMethodRow());
    db.paymentMethods.set("pm-card", integrationMethodRow());
    gateway = new FakePaymob();
    setPaymobClient(gateway);
    saved = [];
    deleted = [];
  });

  afterEach(() => {
    db.restore();
    setPaymobClient(null);
  });

  const manual = (parentId = "par-1") =>
    parentPaymentsService.subscribe(parentId, { parentPlanId: "pp1", paymentMethodId: "pm-manual", receipt: PNG });
  const integration = (parentId = "par-1") =>
    parentPaymentsService.subscribe(parentId, { parentPlanId: "pp1", paymentMethodId: "pm-card", receipt: null });

  describe("POST /subscribe", () => {
    it("manual: payment pending with the receipt URL, no subscription; the amount and the plan snapshot come from the database", async () => {
      const r = await manual();
      assert.equal(r.status, "pending");
      assert.equal(r.amount, 100);
      assert.deepEqual(r.paymentMethod, { id: "pm-manual", name: "Bank transfer", type: "manual" });
      assert.match(String(r.receipt), /\/uploads\/receipts\/file-1\.png$/);
      assert.equal(r.subscription, null);
      assert.ok(!("checkout" in r));
      const p = db.payments.get(r.paymentId)!;
      assert.deepEqual(
        [p.status, p.purpose, p.paymentMethodId, p.receipt, p.planName, p.durationDays, p.includesFinancial, String(p.amount)],
        ["pending", "subscription", "pm-manual", "receipts/file-1.png", "Pro", 30, true, "100"]
      );
      assert.equal(db.subscriptions.length, 0);
      assert.equal(await subscriptionsService.getActive("par-1"), null, "the plan does not start");
    });

    it("integration: payment processing, gateway started with THAT method's decrypted credentials; no secret in the response", async () => {
      const r = await integration();
      assert.equal(r.status, "processing");
      assert.equal(r.receipt, null);
      assert.equal(r.subscription, null);
      assert.equal(gateway.intentions.length, 1);
      const { credentials, input } = gateway.intentions[0]!;
      assert.equal(credentials.secretKey, GATEWAY_SECRET_KEY);
      assert.deepEqual(credentials.integrationIds, [5966344]);
      assert.equal(credentials.notificationUrl, "https://api.example.test/api/payments/callback");
      assert.equal(credentials.redirectionUrl, "https://app.example.test/paid", "the method's redirectionUrl");
      assert.equal(credentials.baseUrl, "https://accept.paymob.com");
      assert.equal(input.amountCents, 10000);
      assert.equal(input.specialReference, r.paymentId);
      assert.equal(r.checkout?.publicKey, "pk_test_example");
      assert.equal(r.checkout?.integrationId, "5966344");
      assert.equal(r.checkout?.environment, "test");
      const text = JSON.stringify(r);
      assert.ok(!text.includes(GATEWAY_SECRET_KEY) && !text.includes(GATEWAY_HMAC));
      assert.equal(db.payments.get(r.paymentId)!.paymobOrderId, "ord-1");
    });

    it("the client cannot set the amount: the plan price is used even if the plan changed since", async () => {
      db.plans.set("pp1", { ...PRO_PLAN, price: new Prisma.Decimal("250.50") });
      const r = await integration();
      assert.equal(r.amount, 250.5);
      assert.equal(gateway.intentions[0]!.input.amountCents, 25050);
    });

    it("400: paymentMethodId missing (schema), unknown or inactive", async () => {
      assert.equal(subscribeSchema.safeParse({ parentPlanId: "pp1" }).success, false);
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "pp1", paymentMethodId: "nope", receipt: PNG }), 400, "paymentMethodId");
      db.paymentMethods.set("pm-off", manualMethodRow("pm-off", { isActive: false }));
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "pp1", paymentMethodId: "pm-off", receipt: PNG }), 400, "paymentMethodId");
      assert.equal(db.payments.size, 0);
    });

    it("400: manual without a receipt; integration with a receipt", async () => {
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "pp1", paymentMethodId: "pm-manual", receipt: null }), 400, "receipt");
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "pp1", paymentMethodId: "pm-manual" }), 400, "receipt");
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "pp1", paymentMethodId: "pm-card", receipt: PNG }), 400, "receipt");
      assert.deepEqual([db.payments.size, saved.length, gateway.intentions.length], [0, 0, 0]);
    });

    it("404: plan missing or inactive", async () => {
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "nope", paymentMethodId: "pm-manual", receipt: PNG }), 404);
      db.plans.set("pp1", { ...PRO_PLAN, status: "inActive" });
      await expectError(manual(), 404);
      assert.equal(db.payments.size, 0);
    });

    it("409: the parent already has an active subscription (the uploaded receipt is removed)", async () => {
      db.subscriptions.push({ id: "s0", parentId: "par-1", status: "active", endDate: addDays(today, 5), includesFinancial: true, includesTracking: true });
      await expectError(manual(), 409, undefined, /active subscription/);
      await expectError(integration(), 409);
      assert.equal(db.payments.size, 0);
      assert.deepEqual(deleted, ["receipts/file-1.png"]);
      assert.equal(gateway.intentions.length, 0);
    });

    it("receipts are images only (jpeg, jpg, png): a PDF is 400 on receipt and nothing is saved", async () => {
      const pdf = { fileName: "r.pdf", mimeType: "application/pdf", base64: "JVBERi0xLjQ=" };
      await expectError(parentPaymentsService.subscribe("par-1", { parentPlanId: "pp1", paymentMethodId: "pm-manual", receipt: pdf }), 400, "receipt");
      assert.deepEqual([db.payments.size, saved.length], [0, 0]);
      for (const mimeType of ["image/jpeg", "image/jpg", "image/png"]) {
        await parentPaymentsService.subscribe("par-2", { parentPlanId: "pp1", paymentMethodId: "pm-manual", receipt: { ...PNG, mimeType } });
      }
      assert.equal(db.payments.size, 3);
    });

    it("gateway failure → 502 and the payment is failed", async () => {
      gateway.failIntention = true;
      await expectError(integration(), 502);
      assert.equal([...db.payments.values()][0]!.status, "failed");
    });
  });

  describe("payment decision notifications (extension)", () => {
    it("approve creates exactly one paymentApproved notification (no student, referenceId = payment id) and one push row per device; a retry adds none", async () => {
      db.devices.push({ parentId: "par-1", token: "tok-1" }, { parentId: "par-2", token: "tok-2" });
      const { paymentId } = await manual();
      await parentPaymentsService.approve("sa-1", paymentId);
      await expectError(parentPaymentsService.approve("sa-1", paymentId), 409);
      assert.equal(db.notifications.length, 1);
      const n = db.notifications[0]!;
      assert.deepEqual(
        [n.parentId, n.alertType, n.referenceId, n.studentId, n.tripId, n.runId, n.pickupPointId],
        ["par-1", "paymentApproved", paymentId, null, null, null, null]
      );
      assert.deepEqual(db.deliveries.map((d) => [d.notificationId, d.token, d.status]), [[n.id, "tok-1", "pending"]]);
    });

    it("reject creates exactly one paymentRejected notification; a retry adds none; no device → no push row", async () => {
      const { paymentId } = await manual();
      await parentPaymentsService.reject("sa-1", paymentId, "Receipt is unreadable");
      await expectError(parentPaymentsService.reject("sa-1", paymentId, "again"), 409);
      assert.deepEqual(db.notifications.map((n) => [n.alertType, n.referenceId, n.studentId]), [["paymentRejected", paymentId, null]]);
      assert.equal(db.deliveries.length, 0);
    });

    it("approve refused (409 already subscribed) creates no notification", async () => {
      const { paymentId } = await manual();
      db.subscriptions.push({ id: "s0", parentId: "par-1", status: "active", endDate: addDays(today, 5), includesFinancial: true, includesTracking: true });
      await expectError(parentPaymentsService.approve("sa-1", paymentId), 409);
      assert.equal(db.notifications.length, 0);
    });

    it("gateway results (callback paid / failed) create no notification", async () => {
      await integration();
      assert.equal(db.notifications.length, 0);
    });
  });

  describe("super admin approve / reject", () => {
    it("approve: pending manual → approved, the subscription starts today for durationDays with the snapshot", async () => {
      const { paymentId } = await manual();
      db.plans.set("pp1", { ...PRO_PLAN, name: "Pro renamed", durationDays: 90 }); // later plan edits do not matter
      const r = await parentPaymentsService.approve("sa-1", paymentId);
      assert.equal(r.status, "approved");
      assert.ok(r.decidedAt);
      const p = db.payments.get(paymentId)!;
      assert.equal(p.decidedByAdminId, "sa-1");
      const s = await subscriptionsService.getActive("par-1");
      assert.equal(s?.startDate, today);
      assert.equal(s?.endDate, addDays(today, 30));
      assert.equal(s?.planName, "Pro");
      assert.equal(p.claimedRef, s?.id);
      assert.equal(db.subscriptions[0]!.paymentId, paymentId, "the payment id is the reference");
    });

    it("approve: 409 when not a pending manual payment (approved, rejected, integration); 404 unknown; approves manual wallet payment", async () => {
      const a = await manual();
      await parentPaymentsService.approve("sa-1", a.paymentId);
      await expectError(parentPaymentsService.approve("sa-1", a.paymentId), 409);
      db.subscriptions[0]!.endDate = addDays(today, -1);
      const b = await manual();
      await parentPaymentsService.reject("sa-1", b.paymentId, "Receipt is unreadable");
      await expectError(parentPaymentsService.approve("sa-1", b.paymentId), 409);
      const c = await integration();
      await expectError(parentPaymentsService.approve("sa-1", c.paymentId), 409);
      await expectError(parentPaymentsService.approve("sa-1", "missing"), 404);

      db.students.set("st-1", { id: "st-1", name: "Ahmed", studentCode: "STU-0001", walletBalance: new Prisma.Decimal(10) });
      db.payments.set("w1", {
        id: "w1",
        parentId: "par-1",
        purpose: "wallet",
        studentId: "st-1",
        paymentMethodId: "pm-manual",
        status: "pending",
        amount: new Prisma.Decimal(5),
        createdAt: new Date(),
      });
      const approvedWallet = await parentPaymentsService.approve("sa-1", "w1");
      assert.equal(approvedWallet.status, "approved");
      assert.equal(approvedWallet.purpose, "wallet");
      assert.equal(String(db.students.get("st-1")!.walletBalance), "15");
      assert.equal(db.walletTransactions.length, 1);
      // v1.5 §13: the notification of a wallet payment names the child.
      assert.equal([...db.notifications.values()].find((n) => n.referenceId === "w1")?.studentId, "st-1");
    });

    it("approve: 409 when the parent already has an active subscription; the payment stays pending", async () => {
      const { paymentId } = await manual();
      db.subscriptions.push({ id: "s0", parentId: "par-1", status: "active", endDate: addDays(today, 5), includesFinancial: true, includesTracking: true });
      await expectError(parentPaymentsService.approve("sa-1", paymentId), 409, undefined, /already has an active subscription/);
      assert.equal(db.payments.get(paymentId)!.status, "pending");
      assert.equal(db.subscriptions.length, 1);
    });

    it("two admins decide at once: exactly one wins, one subscription", async () => {
      const { paymentId } = await manual();
      const results = await Promise.allSettled([
        parentPaymentsService.approve("sa-1", paymentId),
        parentPaymentsService.approve("sa-2", paymentId),
        parentPaymentsService.reject("sa-3", paymentId, "no"),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      for (const r of results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]) assert.equal(statusOf(r.reason), 409);
      assert.ok(db.subscriptions.length <= 1);
      const status = db.payments.get(paymentId)!.status;
      assert.equal(db.subscriptions.length, status === "approved" ? 1 : 0);
    });

    it("two pending payments of one parent approved at once: one subscription, the other gets 409 and stays pending", async () => {
      const a = await manual();
      const b = await manual();
      const results = await Promise.allSettled([parentPaymentsService.approve("sa-1", a.paymentId), parentPaymentsService.approve("sa-2", b.paymentId)]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(db.subscriptions.length, 1);
      assert.equal([...db.payments.values()].filter((p) => p.status === "pending").length, 1);
    });

    it("reject: reason required (schema); pending manual → rejected with the reason, no subscription; 409 otherwise", async () => {
      assert.equal(rejectParentPaymentSchema.safeParse({}).success, false);
      assert.equal(rejectParentPaymentSchema.safeParse({ reason: "   " }).success, false);
      const { paymentId } = await manual();
      const r = await parentPaymentsService.reject("sa-1", paymentId, "Receipt is unreadable");
      assert.equal(r.status, "rejected");
      assert.equal(r.rejectReason, "Receipt is unreadable");
      assert.equal(db.subscriptions.length, 0);
      await expectError(parentPaymentsService.reject("sa-1", paymentId, "again"), 409);
      const c = await integration();
      await expectError(parentPaymentsService.reject("sa-1", c.paymentId, "x"), 409);
    });

    it("GET /parent-payments: lists subscription and wallet payments, filters by status, type and purpose, §11.5 item shape", async () => {
      const m = await manual();
      const i = await integration("par-2");
      db.students.set("st-1", { id: "st-1", name: "Ahmed", studentCode: "STU-0001", walletBalance: new Prisma.Decimal(10) });
      db.payments.set("w1", { id: "w1", parentId: "par-1", purpose: "wallet", studentId: "st-1", status: "processing", amount: new Prisma.Decimal(5), paymentMethodId: "pm-card", createdAt: new Date() });

      const all = await parentPaymentsService.listForAdmin({});
      assert.equal(all.pagination.total, 3);
      const subOnly = await parentPaymentsService.listForAdmin({ purpose: "subscription" });
      assert.equal(subOnly.pagination.total, 2);
      const ids = subOnly.items.map((x) => x.id).sort();
      assert.deepEqual(ids, [i.paymentId, m.paymentId].sort());

      const manualOnly = await parentPaymentsService.listForAdmin({ type: "manual" });
      assert.deepEqual(manualOnly.items.map((x) => x.id), [m.paymentId]);
      const item = manualOnly.items[0]!;
      assert.deepEqual(Object.keys(item).sort(), ["amount", "createdAt", "decidedAt", "id", "parent", "parentPlan", "paymentMethod", "purpose", "receipt", "rejectReason", "status", "student"]);
      assert.deepEqual(item.parent, { id: "par-1", name: "Hassan Ali", phone: "+201222222222" });
      assert.deepEqual(item.parentPlan, { id: "pp1", name: "Pro", nameAr: "برو", price: 100 });
      assert.deepEqual(item.paymentMethod, { id: "pm-manual", name: "Bank transfer", nameAr: "تحويل بنكي", type: "manual" });
      assert.match(String(item.receipt), /receipts\/file-1\.png$/);

      const processing = await parentPaymentsService.listForAdmin({ status: "processing", purpose: "subscription" });
      assert.deepEqual(processing.items.map((x) => x.id), [i.paymentId]);
      assert.equal(processing.items[0]!.receipt, null, "receipt is null for an integration payment");
    });
  });
});
