import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { subscriptionsService } from "../../../src/modules/subscriptions/subscriptions.service";
import { requireProPlan } from "../../../src/core/middlewares/pro-plan.middleware";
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

describe("Parent subscriptions (contract v1.3 §9.1, read side)", () => {
  let db: FakeMoneyDb;
  const today = getTodayDate();

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    db.plans.set("pp1", { ...PLAN });
    db.parents.set("par-1", { id: "par-1", name: "Hassan Ali", phone: "+201" });
    db.parents.set("par-2", { id: "par-2", name: "Mona", phone: "+202" });
  });

  afterEach(() => {
    db.restore();
  });

  it("GET /subscription: the active one; paymentReference is no longer in the object (v1.4 §11.5)", async () => {
    db.subscriptions.push({ id: "s", parentId: "par-1", parentPlanId: "pp1", status: "active", endDate: addDays(today, 3), includesFinancial: true, includesTracking: false, planName: "P", planNameAr: "P", price: new Prisma.Decimal(1), paymentId: "pay-x", startDate: today });
    const s = await subscriptionsService.getActive("par-1");
    assert.equal(s?.id, "s");
    assert.ok(s && !("paymentReference" in s));
    assert.equal(await subscriptionsService.getActive("par-2"), null);
  });

  it("an ended subscription is not active", async () => {
    db.subscriptions.push({ id: "old", parentId: "par-1", status: "active", endDate: addDays(today, -1), includesFinancial: true, includesTracking: true });
    assert.equal(await subscriptionsService.getActive("par-1"), null);
  });

  it("endDate is inclusive: a subscription ending today is still active", async () => {
    db.subscriptions.push({ id: "s", parentId: "par-1", status: "active", endDate: today, includesFinancial: true, includesTracking: false, planName: "P", planNameAr: "P", price: new Prisma.Decimal(1), paymentId: "x", startDate: today });
    assert.equal((await subscriptionsService.getActive("par-1"))?.id, "s");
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
