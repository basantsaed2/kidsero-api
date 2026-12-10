import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { handlePaymentCallback } from "../../../src/modules/payments/paymob-callback.service";
import { subscriptionsService } from "../../../src/modules/subscriptions/subscriptions.service";
import { addDays, getTodayDate } from "../../../src/modules/trips/trip-dates";
import { computePaymobProcessedHmac } from "../../../src/services/paymob/paymob-hmac";
import { PaymobTransaction, setPaymobClient } from "../../../src/services/paymob/paymob-client";
import { FakeMoneyDb } from "../../helpers/fake-money-db";
import { FakePaymob, GATEWAY_API_KEY, GATEWAY_HMAC, integrationMethodRow, PRO_PLAN } from "../../helpers/payment-fixtures";

const sample = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../fixtures/paymob/processed-callback.sample.json"), "utf8")
) as { obj: Record<string, unknown> };

/** The official sample, pointed at our payment through order.merchant_order_id (= special_reference). */
function callbackObj(overrides: Record<string, unknown> = {}, paymentId = "pay-1") {
  const order = { ...(sample.obj.order as Record<string, unknown>), merchant_order_id: paymentId };
  return { ...sample.obj, order, ...overrides };
}

function signed(obj: Record<string, unknown>, secret = GATEWAY_HMAC) {
  return { hmac: computePaymobProcessedHmac(obj, secret), body: { type: "TRANSACTION", obj } };
}

describe("Gateway callback (contract v1.4 §11.5)", () => {
  let db: FakeMoneyDb;
  let gateway: FakePaymob;
  const today = getTodayDate();

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    gateway = new FakePaymob();
    gateway.inquiry = async (id) => ({ ...(callbackObj() as unknown as PaymobTransaction), id });
    setPaymobClient(gateway);
    db.plans.set("pp1", { ...PRO_PLAN });
    db.parents.set("par-1", { id: "par-1", name: "P", phone: "1" });
    db.paymentMethods.set("pm-card", integrationMethodRow());
    db.paymentMethods.set("pm-other", integrationMethodRow("pm-other", { hmac: "another-method-hmac", isDefault: false, defaultSlot: null }));
    // EGP 1000.00 = 100000 cents, as in the docs sample; processing = integration subscribe.
    db.payments.set("pay-1", {
      id: "pay-1",
      parentId: "par-1",
      purpose: "subscription",
      parentPlanId: "pp1",
      studentId: null,
      amount: new Prisma.Decimal("1000.00"),
      currency: "EGP",
      status: "processing",
      paymentMethodId: "pm-card",
      planName: "Pro",
      planNameAr: "برو",
      durationDays: 30,
      includesFinancial: true,
      includesTracking: true,
      paymobTransactionId: null,
      paymobOrderId: "217503754",
      claimedAt: null,
      claimedRef: null,
      createdAt: new Date(),
    });
  });

  afterEach(() => {
    db.restore();
    setPaymobClient(null);
  });

  it("valid success, amount matches, confirmed → paid and the subscription starts today for durationDays (one transaction)", async () => {
    const r = await handlePaymentCallback(signed(callbackObj()));
    assert.equal(r.status, 200);
    assert.equal(r.data.outcome, "paid, subscription started");
    const p = db.payments.get("pay-1")!;
    assert.equal(p.status, "paid");
    assert.equal(p.paymobTransactionId, "192036465");
    const s = await subscriptionsService.getActive("par-1");
    assert.equal(s?.startDate, today);
    assert.equal(s?.endDate, addDays(today, 30));
    assert.equal(s?.planName, "Pro");
    assert.equal(p.claimedRef, s?.id);
    assert.deepEqual(gateway.inquiries, ["192036465"]);
  });

  it("the HMAC is checked with the stored HMAC of THAT payment's method: another method's secret → 400, nothing changes", async () => {
    const r = await handlePaymentCallback(signed(callbackObj(), "another-method-hmac"));
    assert.equal(r.status, 400);
    assert.equal(db.payments.get("pay-1")!.status, "processing");
    db.payments.set("pay-1", { ...db.payments.get("pay-1")!, paymentMethodId: "pm-other" });
    assert.equal((await handlePaymentCallback(signed(callbackObj(), "another-method-hmac"))).status, 200);
  });

  it("invalid or missing HMAC, unknown payment, malformed body → 400 with no change and no inquiry", async () => {
    const { body } = signed(callbackObj());
    for (const hmac of ["0".repeat(128), undefined, "", ["a", "b"]]) {
      assert.equal((await handlePaymentCallback({ hmac, body })).status, 400);
    }
    const unknown = callbackObj({}, "nope");
    (unknown.order as Record<string, unknown>).id = 1;
    assert.equal((await handlePaymentCallback(signed(unknown))).status, 400);
    assert.equal((await handlePaymentCallback({ hmac: "x", body: { type: "TOKEN", obj: {} } })).status, 400);
    assert.equal((await handlePaymentCallback({ hmac: "x", body: null })).status, 400);
    const tampered = signed(callbackObj());
    (tampered.body.obj as Record<string, unknown>).amount_cents = 1;
    assert.equal((await handlePaymentCallback(tampered)).status, 400);
    assert.equal(db.payments.get("pay-1")!.status, "processing");
    assert.equal(db.subscriptions.length, 0);
    assert.equal(gateway.inquiries.length, 0);
  });

  it("a payment without a method (older rows) cannot be verified → 400", async () => {
    db.payments.set("pay-1", { ...db.payments.get("pay-1")!, paymentMethodId: null });
    assert.equal((await handlePaymentCallback(signed(callbackObj()))).status, 400);
  });

  it("duplicate callback is a no-op (200), one subscription", async () => {
    await handlePaymentCallback(signed(callbackObj()));
    const r = await handlePaymentCallback(signed(callbackObj()));
    assert.equal(r.status, 200);
    assert.equal(r.data.outcome, "duplicate");
    assert.equal(db.subscriptions.length, 1);
    assert.equal(gateway.inquiries.length, 1);
  });

  it("concurrent duplicate callbacks: one subscription", async () => {
    const results = await Promise.all([1, 2, 3].map(() => handlePaymentCallback(signed(callbackObj()))));
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(db.subscriptions.length, 1);
    assert.equal(db.payments.get("pay-1")!.status, "paid");
  });

  it("valid failure (declined) → failed, no subscription; a later success on the same checkout still pays", async () => {
    const r = await handlePaymentCallback(signed(callbackObj({ success: false, id: 111 })));
    assert.equal(r.data.outcome, "failed");
    assert.equal(db.payments.get("pay-1")!.status, "failed");
    assert.equal(db.subscriptions.length, 0);
    await handlePaymentCallback(signed(callbackObj()));
    assert.equal(db.payments.get("pay-1")!.status, "paid");
    assert.equal(db.subscriptions.length, 1);
  });

  it("pending transaction → no change", async () => {
    const r = await handlePaymentCallback(signed(callbackObj({ pending: true })));
    assert.equal(r.data.outcome, "pending");
    assert.equal(db.payments.get("pay-1")!.status, "processing");
  });

  it("amount or currency mismatch → failed, no subscription, no inquiry", async () => {
    assert.equal((await handlePaymentCallback(signed(callbackObj({ amount_cents: 99999 })))).data.outcome, "mismatch");
    assert.equal(db.payments.get("pay-1")!.status, "failed");
    db.payments.set("pay-2", { ...db.payments.get("pay-1")!, id: "pay-2", status: "processing", paymobTransactionId: null });
    assert.equal((await handlePaymentCallback(signed(callbackObj({ currency: "USD", id: 777 }, "pay-2")))).data.outcome, "mismatch");
    assert.equal(db.payments.get("pay-2")!.status, "failed");
    assert.equal(db.subscriptions.length, 0);
    assert.equal(gateway.inquiries.length, 0);
  });

  it("the method has an apiKey: the inquiry runs with THAT key; not confirmed → unchanged; inquiry down → 503 (retry)", async () => {
    let usedKey: string | null = null;
    const original = gateway.getTransaction.bind(gateway);
    gateway.getTransaction = async (creds, id) => {
      usedKey = creds.apiKey;
      assert.equal(creds.baseUrl, "https://accept.paymob.com", "constant host, never from the method");
      return original(creds, id);
    };
    gateway.inquiry = async (id) => ({ ...(callbackObj() as unknown as PaymobTransaction), id, success: false });
    assert.equal((await handlePaymentCallback(signed(callbackObj()))).data.outcome, "not confirmed");
    assert.equal(usedKey, GATEWAY_API_KEY);
    gateway.inquiry = async () => {
      throw new Error("network");
    };
    assert.equal((await handlePaymentCallback(signed(callbackObj()))).status, 503);
    assert.equal(db.payments.get("pay-1")!.status, "processing");
    assert.equal(db.subscriptions.length, 0);
  });

  it("the method has no apiKey: the inquiry is skipped; HMAC, amount, currency and the unique transaction id still apply", async () => {
    db.paymentMethods.set("pm-card", integrationMethodRow("pm-card", { apiKey: null }));
    const bad = signed(callbackObj());
    assert.equal((await handlePaymentCallback({ hmac: "0".repeat(128), body: bad.body })).status, 400, "HMAC");
    assert.equal((await handlePaymentCallback(signed(callbackObj({ amount_cents: 1 })))).data.outcome, "mismatch", "amount");
    db.payments.set("pay-2", { ...db.payments.get("pay-1")!, id: "pay-2", status: "processing", paymobTransactionId: null, paymobOrderId: "x2" });
    assert.equal((await handlePaymentCallback(signed(callbackObj({ currency: "USD", id: 778 }, "pay-2")))).data.outcome, "mismatch", "currency");
    db.payments.set("pay-3", { ...db.payments.get("pay-1")!, id: "pay-3", status: "processing", paymobTransactionId: null, paymobOrderId: "x3" });
    const r = await handlePaymentCallback(signed(callbackObj({ id: 900 }, "pay-3")));
    assert.equal(r.data.outcome, "paid, subscription started");
    assert.equal(gateway.inquiries.length, 0, "no inquiry without an apiKey");
    assert.equal((await handlePaymentCallback(signed(callbackObj({ id: 900 }, "pay-3")))).data.outcome, "duplicate");
    assert.equal(db.subscriptions.length, 1);
  });

  const activeSub = (endDate: string) => ({
    id: "s0",
    parentId: "par-1",
    parentPlanId: "basic",
    planName: "Basic",
    planNameAr: "أساسي",
    price: new Prisma.Decimal("50.00"),
    paymentId: "old-pay",
    status: "active",
    startDate: addDays(today, -20),
    endDate,
    includesFinancial: false,
    includesTracking: true,
  });

  it("success with an active subscription EXTENDS it by the paid plan's durationDays; it keeps its own plan and flags", async () => {
    db.subscriptions.push(activeSub(addDays(today, 10)));
    const r = await handlePaymentCallback(signed(callbackObj()));
    assert.equal(r.data.outcome, "paid, subscription extended");
    assert.equal(db.subscriptions.length, 1, "no second subscription");
    const s = db.subscriptions[0]!;
    assert.equal(s.endDate, addDays(today, 40), "endDate + 30 calendar days");
    assert.deepEqual([s.planName, s.parentPlanId, s.includesFinancial, s.includesTracking, s.startDate], ["Basic", "basic", false, true, addDays(today, -20)]);
    const p = db.payments.get("pay-1")!;
    assert.equal(p.status, "paid");
    assert.equal(p.claimedRef, "s0", "payment linked to the extended subscription");
    assert.ok(p.claimedAt instanceof Date);
  });

  it("two concurrent success callbacks for two different payments extend twice; a duplicate of the same payment extends once", async () => {
    db.subscriptions.push(activeSub(addDays(today, 10)));
    db.payments.set("pay-2", { ...db.payments.get("pay-1")!, id: "pay-2", paymobOrderId: "x2" });
    const results = await Promise.all([
      handlePaymentCallback(signed(callbackObj())),
      handlePaymentCallback(signed(callbackObj({ id: 555 }, "pay-2"))),
      handlePaymentCallback(signed(callbackObj())), // duplicate of pay-1
    ]);
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results));
    assert.equal(db.subscriptions.length, 1);
    assert.equal(db.subscriptions[0]!.endDate, addDays(today, 70), "10 + 30 + 30");
    assert.deepEqual([db.payments.get("pay-1")!.status, db.payments.get("pay-2")!.status], ["paid", "paid"]);
    await handlePaymentCallback(signed(callbackObj()));
    assert.equal(db.subscriptions[0]!.endDate, addDays(today, 70), "a later duplicate changes nothing");
  });

  it("success when the subscription has expired → a new subscription from that day", async () => {
    db.subscriptions.push(activeSub(addDays(today, -1)));
    const r = await handlePaymentCallback(signed(callbackObj()));
    assert.equal(r.data.outcome, "paid, subscription started");
    assert.equal(db.subscriptions.length, 2);
    assert.equal(db.subscriptions[0]!.endDate, addDays(today, -1), "the expired one is untouched");
    const s = await subscriptionsService.getActive("par-1");
    assert.deepEqual([s?.startDate, s?.endDate, s?.planName], [today, addDays(today, 30), "Pro"]);
  });

  it("refund after use → refunded, only logged (no reversal); void of a processing payment → refunded", async () => {
    await handlePaymentCallback(signed(callbackObj()));
    const r = await handlePaymentCallback(signed(callbackObj({ id: 999, is_refund: true, has_parent_transaction: true })));
    assert.equal(r.data.outcome, "refunded");
    assert.equal(db.payments.get("pay-1")!.status, "refunded");
    assert.equal(db.subscriptions.length, 1, "the subscription is not reversed");
    db.payments.set("pay-2", { ...db.payments.get("pay-1")!, id: "pay-2", status: "processing", paymobTransactionId: null, claimedAt: null });
    await handlePaymentCallback(signed(callbackObj({ is_voided: true }, "pay-2")));
    assert.equal(db.payments.get("pay-2")!.status, "refunded");
  });

  it("wallet charge payments go through the same callback: paid, wallet credited, no subscription", async () => {
    db.students.set("st-1", { id: "st-1", name: "Ahmed", walletBalance: new Prisma.Decimal("50.00") });
    db.payments.set("w-1", {
      ...db.payments.get("pay-1")!,
      id: "w-1",
      purpose: "wallet",
      parentPlanId: null,
      studentId: "st-1",
      paymobOrderId: "x",
    });
    const r = await handlePaymentCallback(signed(callbackObj({}, "w-1")));
    assert.equal(r.data.outcome, "paid, wallet charged");
    assert.equal(db.payments.get("w-1")!.status, "paid");
    assert.ok(db.payments.get("w-1")!.claimedAt !== null);
    assert.equal(String(db.students.get("st-1")!.walletBalance), "1050");
    assert.equal(db.walletTransactions.length, 1);
    assert.equal(db.subscriptions.length, 0);
  });

  it("manual payments are never decided by a callback (approved/rejected stay)", async () => {
    db.payments.set("pay-1", { ...db.payments.get("pay-1")!, status: "rejected" });
    assert.equal((await handlePaymentCallback(signed(callbackObj()))).data.outcome, "no change");
    assert.equal(db.payments.get("pay-1")!.status, "rejected");
  });

  it("falls back to the gateway order id when merchant_order_id is missing", async () => {
    const obj = callbackObj();
    (obj.order as Record<string, unknown>).merchant_order_id = null;
    assert.equal((await handlePaymentCallback(signed(obj))).status, 200);
    assert.equal(db.payments.get("pay-1")!.status, "paid");
  });
});
