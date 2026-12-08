import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../src/prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { parentPlansService } from "../../../src/modules/parent-plans/parent-plans.service";
import {
  createParentPlanSchema,
  parentPlanListQuerySchema,
  updateParentPlanSchema,
} from "../../../src/modules/parent-plans/parent-plans.schema";
import { addDays, getTodayDate } from "../../../src/modules/trips/trip-dates";

const body = {
  name: "Pro",
  nameAr: "برو",
  description: "Wallet, purchase control, and live bus tracking",
  descriptionAr: "المحفظة والتحكم في المشتريات وتتبع الحافلة",
  price: 100,
  durationDays: 30,
  includesFinancial: true,
  includesTracking: true,
  status: "active" as const,
};

describe("Parent plans (contract v1.3 §5.3)", () => {
  const original = { parentPlan: prisma.parentPlan, parentSubscription: prisma.parentSubscription };
  let plans: Map<string, Record<string, unknown>>;
  let subs: Array<Record<string, unknown>>;
  let lastWhere: unknown;

  beforeEach(() => {
    plans = new Map();
    subs = [];
    let seq = 0;
    Object.defineProperty(prisma, "parentPlan", {
      configurable: true,
      value: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `pp${++seq}`, ...data };
          plans.set(row.id, row);
          return row;
        },
        findUnique: async ({ where }: { where: { id: string } }) => plans.get(where.id) ?? null,
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          lastWhere = where;
          return [...plans.values()].filter((p) => !where.status || p.status === where.status);
        },
        count: async () => plans.size,
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = { ...plans.get(where.id)!, ...data };
          plans.set(where.id, row);
          return row;
        },
        delete: async ({ where }: { where: { id: string } }) => plans.delete(where.id),
      },
    });
    Object.defineProperty(prisma, "parentSubscription", {
      configurable: true,
      value: {
        count: async ({ where }: { where: { parentPlanId: string; status: string; endDate: { gte: string } } }) =>
          subs.filter((s) => s.parentPlanId === where.parentPlanId && s.status === where.status && String(s.endDate) >= where.endDate.gte).length,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(prisma, "parentPlan", { value: original.parentPlan, configurable: true });
    Object.defineProperty(prisma, "parentSubscription", { value: original.parentSubscription, configurable: true });
  });

  it("create returns the request keys plus id; price is stored as a Decimal and returned as a number", async () => {
    const created = await parentPlansService.create(createParentPlanSchema.parse(body));
    assert.ok(plans.get(created.id)!.price instanceof Prisma.Decimal);
    assert.deepEqual(created, { id: created.id, ...body });
  });

  it("validation: price > 0 with ≤ 2 decimals, durationDays integer > 0, bilingual keys and status required", () => {
    assert.equal(createParentPlanSchema.safeParse(body).success, true);
    for (const bad of [
      { price: 0 },
      { price: 10.555 },
      { durationDays: 0 },
      { durationDays: 1.5 },
      { nameAr: "" },
      { descriptionAr: undefined },
      { status: "disabled" },
      { includesTracking: "yes" },
    ]) {
      assert.equal(createParentPlanSchema.safeParse({ ...body, ...bad }).success, false, JSON.stringify(bad));
    }
    assert.equal(updateParentPlanSchema.safeParse({ price: -1 }).success, false);
    assert.equal(updateParentPlanSchema.safeParse({ status: "inActive" }).success, true);
    assert.equal(parentPlanListQuerySchema.safeParse({ status: "inActive", page: "2" }).success, true);
  });

  it("list filters by status and searches both languages", async () => {
    await parentPlansService.create(createParentPlanSchema.parse(body));
    await parentPlansService.create(createParentPlanSchema.parse({ ...body, status: "inActive" }));
    const page = await parentPlansService.list({ status: "inActive", search: "برو" });
    assert.equal(page.items.length, 1);
    assert.deepEqual(lastWhere, { OR: [{ name: { contains: "برو" } }, { nameAr: { contains: "برو" } }], status: "inActive" });
  });

  it("get/update/delete 404 for a missing plan", async () => {
    for (const p of [parentPlansService.getById("x"), parentPlansService.update("x", { name: "a" }), parentPlansService.remove("x")]) {
      await assert.rejects(p, (e) => e instanceof AppError && e.statusCode === 404);
    }
  });

  it("DELETE → 409 while a parent has an active subscription; allowed once it ended", async () => {
    const created = await parentPlansService.create(createParentPlanSchema.parse(body));
    subs.push({ parentPlanId: created.id, status: "active", endDate: getTodayDate() });
    await assert.rejects(parentPlansService.remove(created.id), (e) => e instanceof AppError && e.statusCode === 409);
    subs[0]!.endDate = addDays(getTodayDate(), -1);
    assert.deepEqual(await parentPlansService.remove(created.id), {});
    assert.equal(plans.size, 0);
  });

  it("parent list hides status and returns active plans only", async () => {
    Object.assign((prisma as unknown as { parentPlan: Record<string, unknown> }).parentPlan, {
      findMany: async ({ where }: { where: { status: string } }) => [...plans.values()].filter((p) => p.status === where.status),
    });
    await parentPlansService.create(createParentPlanSchema.parse(body));
    await parentPlansService.create(createParentPlanSchema.parse({ ...body, status: "inActive" }));
    const list = await parentPlansService.listActiveForParent();
    assert.equal(list.length, 1);
    assert.equal("status" in list[0]!, false);
  });
});
