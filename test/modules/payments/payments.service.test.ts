import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { env } from "../../../src/config/env";
import { AppError } from "../../../src/core/errors/app-error";
import { paymentsService } from "../../../src/modules/payments/payments.service";
import { createPaymentSchema } from "../../../src/modules/payments/payments.schema";
import { CreateIntentionInput, PaymobClient, setPaymobClient } from "../../../src/services/paymob/paymob-client";
import { getTodayDate } from "../../../src/modules/trips/trip-dates";
import { FakeMoneyDb } from "../../helpers/fake-money-db";

function statusOf(err: unknown) {
  return err instanceof AppError ? err.statusCode : undefined;
}

describe("POST /api/parents/payments (Paymob extension)", () => {
  let db: FakeMoneyDb;
  let intents: CreateIntentionInput[];
  let failIntention = false;
  const savedMode = env.paymentMode;

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    db.parents.set("par-1", { id: "par-1", name: "Hassan Ali Omar", phone: "+201222222222" });
    db.parents.set("par-2", { id: "par-2", name: "Mona", phone: "+202" });
    db.plans.set("pp1", { id: "pp1", name: "Pro", nameAr: "برو", price: new Prisma.Decimal("100.10"), durationDays: 30, includesFinancial: true, includesTracking: true, status: "active" });
    (env as { paymentMode: string }).paymentMode = "paymob";
    intents = [];
    failIntention = false;
    const fake: PaymobClient = {
      createIntention: async (input) => {
        if (failIntention) throw new Error("down");
        intents.push(input);
        return { intentionId: "pi_test_1", clientSecret: "egy_csk_test_1", orderId: "555" };
      },
      getTransaction: async () => {
        throw new Error("not used");
      },
    };
    setPaymobClient(fake);
  });

  afterEach(() => {
    db.restore();
    setPaymobClient(null);
    (env as { paymentMode: string }).paymentMode = savedMode;
  });

  it("subscription amount comes from the plan in the database (integer cents, EGP, special_reference = payments.id)", async () => {
    const r = await paymentsService.create("par-1", { purpose: "subscription", parentPlanId: "pp1" });
    assert.equal(r.amount, 100.1);
    assert.equal(r.status, "pending");
    assert.equal(r.paymentReference, r.id);
    assert.equal(intents[0]!.amountCents, 10010);
    assert.equal(intents[0]!.currency, "EGP");
    assert.equal(intents[0]!.specialReference, r.id);
    assert.equal(intents[0]!.billing.firstName, "Hassan");
    assert.equal(intents[0]!.billing.lastName, "Ali Omar");
    assert.equal(r.checkout.clientSecret, "egy_csk_test_1");
    assert.match(r.checkout.checkoutUrl, /clientSecret=egy_csk_test_1/);
    assert.equal(db.payments.get(r.id)!.paymobOrderId, "555");
  });

  it("the client cannot change the subscription amount (amount key rejected)", () => {
    assert.equal(createPaymentSchema.safeParse({ purpose: "subscription", parentPlanId: "pp1", amount: 1 }).success, false);
    assert.equal(createPaymentSchema.safeParse({ purpose: "subscription", parentPlanId: "pp1" }).success, true);
  });

  it("wallet: amount > 0 with at most 2 decimals", () => {
    for (const amount of [0, -5, 10.123, "10"]) {
      assert.equal(createPaymentSchema.safeParse({ purpose: "wallet", studentId: "s1", amount }).success, false, String(amount));
    }
    assert.equal(createPaymentSchema.safeParse({ purpose: "wallet", studentId: "s1", amount: 10.5 }).success, true);
  });

  it("wallet requires an active financial plan (403) and a linked student (404)", async () => {
    await assert.rejects(paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 50 }), (e) => statusOf(e) === 403);
    db.subscriptions.push({ id: "s", parentId: "par-1", status: "active", endDate: getTodayDate(), includesFinancial: true, includesTracking: false });
    await assert.rejects(paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 50 }), (e) => statusOf(e) === 404);
    db.links.push({ parentId: "par-1", studentId: "s1" });
    const r = await paymentsService.create("par-1", { purpose: "wallet", studentId: "s1", amount: 50.25 });
    assert.equal(r.amount, 50.25);
    assert.equal(intents.at(-1)!.amountCents, 5025);
  });

  it("subscription: 404 for an inactive plan, 409 when already subscribed", async () => {
    db.plans.get("pp1")!.status = "inActive";
    await assert.rejects(paymentsService.create("par-1", { purpose: "subscription", parentPlanId: "pp1" }), (e) => statusOf(e) === 404);
    db.plans.get("pp1")!.status = "active";
    db.subscriptions.push({ id: "s", parentId: "par-1", status: "active", endDate: getTodayDate() });
    await assert.rejects(paymentsService.create("par-1", { purpose: "subscription", parentPlanId: "pp1" }), (e) => statusOf(e) === 409);
  });

  it("Paymob failure → 502 and the payment is marked failed", async () => {
    failIntention = true;
    await assert.rejects(paymentsService.create("par-1", { purpose: "subscription", parentPlanId: "pp1" }), (e) => statusOf(e) === 502);
    assert.equal([...db.payments.values()][0]!.status, "failed");
  });

  it("payments not configured → 503", async () => {
    (env as { paymentMode: string }).paymentMode = "trusting";
    await assert.rejects(paymentsService.create("par-1", { purpose: "subscription", parentPlanId: "pp1" }), (e) => statusOf(e) === 503);
  });

  it("GET /payments/{id}: own payment only (404 for another parent's)", async () => {
    const r = await paymentsService.create("par-1", { purpose: "subscription", parentPlanId: "pp1" });
    assert.equal((await paymentsService.getOwn("par-1", r.id)).status, "pending");
    await assert.rejects(paymentsService.getOwn("par-2", r.id), (e) => statusOf(e) === 404);
    await assert.rejects(paymentsService.getOwn("par-1", "missing"), (e) => statusOf(e) === 404);
    assert.equal("checkout" in (await paymentsService.getOwn("par-1", r.id)), false);
  });
});
