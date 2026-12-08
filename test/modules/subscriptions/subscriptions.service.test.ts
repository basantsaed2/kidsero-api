import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { subscriptionsService } from "../../../src/modules/subscriptions/subscriptions.service";
import { subscribeSchema } from "../../../src/modules/subscriptions/subscriptions.schema";
import { requireProPlan } from "../../../src/core/middlewares/pro-plan.middleware";
import {
  paymobPaymentVerifier,
  setPaymentVerifier,
  trustingPaymentVerifier,
} from "../../../src/modules/payments/payment-verifier";
import { addDays, getTodayDate } from "../../../src/modules/trips/trip-dates";
import { FakeMoneyDb } from "../../helpers/fake-money-db";

function statusOf(err: unknown) {
  return err instanceof AppError ? err.statusCode : undefined;
}

async function expectStatus(p: Promise<unknown>, status: number, message?: RegExp) {
  await assert.rejects(p, (err: unknown) => {
    assert.equal(statusOf(err), status, String(err));
    if (message) assert.match((err as Error).message, message);
    return true;
  });
}

const PLAN = {
  id: "pp1",
  name: "Pro",
  nameAr: "برو",
  description: "d",
  descriptionAr: "د",
  price: new Prisma.Decimal("100.00"),
  durationDays: 30,
  includesFinancial: true,
  includesTracking: true,
  status: "active",
};

function paidPayment(id: string, parentId: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    parentId,
    purpose: "subscription",
    parentPlanId: "pp1",
    studentId: null,
    amount: new Prisma.Decimal("100.00"),
    currency: "EGP",
    status: "paid",
    claimedAt: null,
    claimedRef: null,
    paymobTransactionId: `tx-${id}`,
    ...extra,
  };
}

describe("Parent subscriptions (contract v1.3 §9.1)", () => {
  let db: FakeMoneyDb;
  const today = getTodayDate();

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    db.plans.set("pp1", { ...PLAN });
    db.parents.set("par-1", { id: "par-1", name: "Hassan Ali", phone: "+201" });
    db.parents.set("par-2", { id: "par-2", name: "Mona", phone: "+202" });
    setPaymentVerifier(paymobPaymentVerifier);
  });

  afterEach(() => {
    db.restore();
    setPaymentVerifier(null);
  });

  it("subscribe snapshots the plan; endDate = startDate + durationDays; paymentReference is the payment id", async () => {
    db.payments.set("pay-1", paidPayment("pay-1", "par-1"));
    const s = await subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" });
    assert.equal(s.status, "active");
    assert.equal(s.startDate, today);
    assert.equal(s.endDate, addDays(today, 30));
    assert.equal(s.price, 100);
    assert.equal(s.paymentReference, "pay-1");
    assert.equal(s.planName, "Pro");
    assert.equal(db.payments.get("pay-1")!.claimedRef, s.id);

    // Later plan edits never change the subscription.
    db.plans.set("pp1", { ...PLAN, name: "Pro 2", price: new Prisma.Decimal("150.00"), includesTracking: false });
    const active = await subscriptionsService.getActive("par-1");
    assert.equal(active?.planName, "Pro");
    assert.equal(active?.price, 100);
    assert.equal(active?.includesTracking, true);
  });

  it("404 when the plan is missing or inactive", async () => {
    db.payments.set("pay-1", paidPayment("pay-1", "par-1"));
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "nope", paymentReference: "pay-1" }), 404);
    db.plans.set("pp1", { ...PLAN, status: "inActive" });
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" }), 404);
  });

  it("409 when the parent already has an active subscription", async () => {
    db.payments.set("pay-1", paidPayment("pay-1", "par-1"));
    db.payments.set("pay-2", paidPayment("pay-2", "par-1"));
    await subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" });
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-2" }), 409, /active subscription/);
    assert.equal(db.payments.get("pay-2")!.claimedAt, null, "the second payment stays unclaimed");
  });

  it("an ended subscription is not active: the parent can subscribe again after endDate", async () => {
    db.subscriptions.push({ id: "old", parentId: "par-1", status: "active", endDate: addDays(today, -1), includesFinancial: true, includesTracking: true });
    assert.equal(await subscriptionsService.getActive("par-1"), null);
    db.payments.set("pay-1", paidPayment("pay-1", "par-1"));
    const s = await subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" });
    assert.equal(s.startDate, today);
  });

  it("endDate is inclusive: a subscription ending today is still active", async () => {
    db.subscriptions.push({ id: "s", parentId: "par-1", status: "active", endDate: today, includesFinancial: true, includesTracking: false, planName: "P", planNameAr: "P", price: new Prisma.Decimal(1), paymentId: "x", startDate: today });
    assert.equal((await subscriptionsService.getActive("par-1"))?.id, "s");
  });

  it("concurrent double subscribe with two paid payments: exactly one succeeds, the other gets 409", async () => {
    db.payments.set("pay-1", paidPayment("pay-1", "par-1"));
    db.payments.set("pay-2", paidPayment("pay-2", "par-1"));
    const results = await Promise.allSettled([
      subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" }),
      subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-2" }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.equal(statusOf(rejected.reason), 409);
    assert.equal(db.subscriptions.length, 1);
    assert.equal([...db.payments.values()].filter((p) => p.claimedAt).length, 1);
  });

  it("reused paymentReference → 409 (also for another parent → 404)", async () => {
    db.payments.set("pay-1", paidPayment("pay-1", "par-1"));
    await subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" });
    db.subscriptions[0]!.endDate = addDays(today, -1); // let it expire so only the reference rule applies
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pay-1" }), 409, /already used/);
    await expectStatus(subscriptionsService.subscribe("par-2", { parentPlanId: "pp1", paymentReference: "pay-1" }), 404);
  });

  it("payment errors: unknown 404, another parent's 404, not paid 400, wrong amount/plan 400", async () => {
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "missing" }), 404);
    db.payments.set("other", paidPayment("other", "par-2"));
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "other" }), 404);
    db.payments.set("pending", paidPayment("pending", "par-1", { status: "pending" }));
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "pending" }), 400, /not completed/);
    db.payments.set("cheap", paidPayment("cheap", "par-1", { amount: new Prisma.Decimal("1.00") }));
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "cheap" }), 400, /does not match/);
    db.payments.set("wallet", paidPayment("wallet", "par-1", { purpose: "wallet", parentPlanId: null, studentId: "s1" }));
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "wallet" }), 400, /does not match/);
    assert.equal(db.subscriptions.length, 0);
  });

  it("trusting verifier (development): an unknown reference works once, then 409", async () => {
    setPaymentVerifier(trustingPaymentVerifier);
    const s = await subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "receipt-88421" });
    assert.equal(s.paymentReference, "receipt-88421");
    db.subscriptions[0]!.endDate = addDays(today, -1);
    await expectStatus(subscriptionsService.subscribe("par-1", { parentPlanId: "pp1", paymentReference: "receipt-88421" }), 409);
    await expectStatus(subscriptionsService.subscribe("par-2", { parentPlanId: "pp1", paymentReference: "receipt-88421" }), 404);
  });

  it("subscribe body validation", () => {
    assert.equal(subscribeSchema.safeParse({ parentPlanId: "pp1" }).success, false);
    assert.equal(subscribeSchema.safeParse({ parentPlanId: "pp1", paymentReference: "  " }).success, false);
    assert.equal(subscribeSchema.safeParse({ parentPlanId: "pp1", paymentReference: "r".repeat(192) }).success, false);
  });
});

describe("requireProPlan guard (contract v1.3 §0.10)", () => {
  let db: FakeMoneyDb;
  const today = getTodayDate();

  beforeEach(() => {
    db = new FakeMoneyDb().install();
  });
  afterEach(() => db.restore());

  async function run(feature: "financial" | "tracking", parentId = "par-1") {
    const req = { user: { id: parentId, panel: "parent" } } as unknown as Request;
    let error: unknown;
    let passed = false;
    await requireProPlan(feature)(req, {} as Response, (err?: unknown) => {
      if (err) error = err;
      else passed = true;
    });
    return { error, passed };
  }

  function sub(extra: Record<string, unknown>) {
    db.subscriptions.push({ id: `s${db.subscriptions.length}`, parentId: "par-1", status: "active", endDate: today, includesFinancial: true, includesTracking: true, ...extra });
  }

  it("missing subscription → 403 Pro plan required", async () => {
    const { error } = await run("financial");
    assert.equal(statusOf(error), 403);
    assert.equal((error as Error).message, "Pro plan required");
  });

  it("expired subscription → 403", async () => {
    sub({ endDate: addDays(today, -1) });
    assert.equal(statusOf((await run("financial")).error), 403);
  });

  it("inactive (canceled) subscription → 403", async () => {
    sub({ status: "canceled" });
    assert.equal(statusOf((await run("tracking")).error), 403);
  });

  it("active subscription without the feature → 403; with it → passes", async () => {
    sub({ includesFinancial: false, includesTracking: true });
    assert.equal(statusOf((await run("financial")).error), 403);
    assert.equal((await run("tracking")).passed, true);
  });

  it("another parent's subscription does not count", async () => {
    sub({});
    assert.equal(statusOf((await run("financial", "par-2")).error), 403);
  });

  it("anyLinkedParentHasFeature: at least one linked parent with an active financial plan", async () => {
    db.links.push({ parentId: "par-1", studentId: "s1" }, { parentId: "par-2", studentId: "s1" });
    assert.equal(await subscriptionsService.anyLinkedParentHasFeature("s1", "financial"), false);
    sub({});
    assert.equal(await subscriptionsService.anyLinkedParentHasFeature("s1", "financial"), true);
    assert.equal(await subscriptionsService.anyLinkedParentHasFeature("s2", "financial"), false);
  });
});
