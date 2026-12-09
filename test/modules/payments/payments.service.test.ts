import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { paymentsService } from "../../../src/modules/payments/payments.service";
import { createPaymentSchema } from "../../../src/modules/payments/payments.schema";
import { setPaymobClient } from "../../../src/services/paymob/paymob-client";
import { getTodayDate } from "../../../src/modules/trips/trip-dates";
import { FakeMoneyDb } from "../../helpers/fake-money-db";
import { FakePaymob, GATEWAY_HMAC, GATEWAY_SECRET_KEY, integrationMethodRow, manualMethodRow } from "../../helpers/payment-fixtures";

const statusOf = (err: unknown) => (err instanceof AppError ? err.statusCode : undefined);

describe("POST /api/parents/payments: wallet charge through the gateway (v1.4)", () => {
  let db: FakeMoneyDb;
  let gateway: FakePaymob;

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    db.parents.set("par-1", { id: "par-1", name: "Hassan Ali Omar", phone: "+201222222222" });
    db.parents.set("par-2", { id: "par-2", name: "Mona", phone: "+202" });
    db.subscriptions.push({ id: "s", parentId: "par-1", status: "active", endDate: getTodayDate(), includesFinancial: true, includesTracking: false });
    db.links.push({ parentId: "par-1", studentId: "s1" });
    db.paymentMethods.set("pm-manual", manualMethodRow());
    db.paymentMethods.set("pm-card", integrationMethodRow());
    gateway = new FakePaymob();
    setPaymobClient(gateway);
  });

  afterEach(() => {
    db.restore();
    setPaymobClient(null);
  });

  it("schema: purpose wallet only (subscription → 400: use /subscribe); amount > 0 with at most 2 decimals", () => {
    assert.equal(createPaymentSchema.safeParse({ purpose: "subscription", parentPlanId: "pp1" }).success, false);
    for (const amount of [0, -5, 10.123, "10"]) {
      assert.equal(createPaymentSchema.safeParse({ purpose: "wallet", studentId: "s1", amount }).success, false, String(amount));
    }
    assert.equal(createPaymentSchema.safeParse({ purpose: "wallet", studentId: "s1", amount: 10.5 }).success, true);
    assert.equal(createPaymentSchema.safeParse({ purpose: "wallet", studentId: "s1", amount: 10, extra: 1 }).success, false);
  });

  it("uses the default active integration method's credentials; processing; paymentReference = payments.id", async () => {
    const r = await paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 50.25 });
    assert.equal(r.status, "processing");
    assert.equal(r.amount, 50.25);
    assert.equal(r.paymentReference, r.id);
    assert.equal(r.paymentMethodId, "pm-card");
    const { credentials, input } = gateway.intentions[0]!;
    assert.equal(credentials.secretKey, GATEWAY_SECRET_KEY);
    assert.equal(credentials.redirectionUrl, "https://app.example.test/paid", "the wallet uses the default method's redirectionUrl");
    assert.equal(input.amountCents, 5025);
    assert.equal(input.specialReference, r.id);
    assert.equal(input.billing.firstName, "Hassan");
    assert.equal(r.checkout.publicKey, "pk_test_example");
    const text = JSON.stringify(r);
    assert.ok(!text.includes(GATEWAY_SECRET_KEY) && !text.includes(GATEWAY_HMAC));
  });

  it("order: Pro plan 403, linked student 404, no gateway 409", async () => {
    await assert.rejects(paymentsService.create("par-2", { purpose: "wallet", studentId: "s1", amount: 5 }), (e) => statusOf(e) === 403);
    await assert.rejects(paymentsService.create("par-1", { purpose: "wallet", studentId: "s9", amount: 5 }), (e) => statusOf(e) === 404);
    db.paymentMethods.delete("pm-card");
    await assert.rejects(
      paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 5 }),
      (e: AppError) => e.statusCode === 409 && /No payment gateway is configured/.test(e.message)
    );
    assert.equal(db.payments.size, 0);
  });

  it("gateway failure → 502 and the payment is failed", async () => {
    gateway.failIntention = true;
    await assert.rejects(paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 5 }), (e) => statusOf(e) === 502);
    assert.equal([...db.payments.values()][0]!.status, "failed");
  });

  it("GET /payments/{id} works for a plan payment: status, amount, rejectReason, decidedAt, paymentMethod; owner only", async () => {
    const decidedAt = new Date("2026-12-09T10:00:00Z");
    db.payments.set("sub-pay", {
      id: "sub-pay",
      parentId: "par-1",
      purpose: "subscription",
      parentPlanId: "pp1",
      studentId: null,
      amount: new Prisma.Decimal("100.00"),
      currency: "EGP",
      status: "rejected",
      rejectReason: "Receipt is unreadable",
      decidedAt,
      paymentMethodId: "pm-manual",
      claimedAt: null,
      paidAt: null,
      createdAt: new Date(),
    });
    const r = await paymentsService.getOwn("par-1", "sub-pay");
    assert.deepEqual(
      [r.status, r.amount, r.rejectReason, r.decidedAt, r.paymentMethod],
      ["rejected", 100, "Receipt is unreadable", decidedAt, { id: "pm-manual", name: "Bank transfer", type: "manual" }]
    );
    await assert.rejects(paymentsService.getOwn("par-2", "sub-pay"), (e) => statusOf(e) === 404);
    db.payments.set("sub-pay", { ...db.payments.get("sub-pay")!, status: "pending", rejectReason: null, decidedAt: null });
    const pending = await paymentsService.getOwn("par-1", "sub-pay");
    assert.deepEqual([pending.rejectReason, pending.decidedAt], [null, null]);
  });

  it("wallet gateway: no default + exactly one active integration → that one; two without a default → 409", async () => {
    db.paymentMethods.set("pm-card", integrationMethodRow("pm-card", { isDefault: false, defaultSlot: null }));
    const r = await paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 5 });
    assert.equal(r.paymentMethodId, "pm-card");
    db.paymentMethods.set("pm-card-2", integrationMethodRow("pm-card-2", { isDefault: false, defaultSlot: null }));
    await assert.rejects(paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 5 }), (e: AppError) => e.statusCode === 409);
    db.paymentMethods.set("pm-card-2", integrationMethodRow("pm-card-2", { isDefault: true, defaultSlot: true }));
    assert.equal((await paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 5 })).paymentMethodId, "pm-card-2", "the default wins");
  });

  it("GET /payments/{id}: own payment only (404 for another parent's), no checkout", async () => {
    const r = await paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 5 });
    assert.equal((await paymentsService.getOwn("par-1", r.id)).status, "processing");
    await assert.rejects(paymentsService.getOwn("par-2", r.id), (e) => statusOf(e) === 404);
    await assert.rejects(paymentsService.getOwn("par-1", "missing"), (e) => statusOf(e) === 404);
    assert.equal("checkout" in (await paymentsService.getOwn("par-1", r.id)), false);
  });
});
