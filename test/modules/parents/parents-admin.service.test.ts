import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../../src/prisma/client";
import { parentsAdminService } from "../../../src/modules/parents/parents-admin.service";
import { adminParentListQuerySchema } from "../../../src/modules/parents/parents.schema";
import { getTodayDate } from "../../../src/modules/trips/trip-dates";
import { dashboardService } from "../../../src/modules/dashboard/dashboard.service";

describe("Super admin GET /parents (contract v1.3 §5.2)", () => {
  const original = prisma.parent;
  let findManyArgs: Record<string, unknown> | undefined;
  let countArgs: Record<string, unknown> | undefined;

  beforeEach(() => {
    findManyArgs = undefined;
    Object.defineProperty(prisma, "parent", {
      configurable: true,
      value: {
        findMany: async (args: Record<string, unknown>) => {
          findManyArgs = args;
          return [
            {
              id: "pr1",
              name: "Hassan",
              phone: "+201222222222",
              alternativePhone: "+201233333333",
              image: null,
              children: [
                { student: { id: "s1", name: "Ahmed", studentCode: "STU-0001", walletBalance: 50, organization: { name: "Future School", nameAr: "مدرسة المستقبل" } } },
                { student: { id: "s2", name: "Zed", studentCode: "STU-0002", walletBalance: 25.5, organization: null } },
              ],
              subscriptions: [
                {
                  id: "sub1",
                  parentPlanId: "pp1",
                  planName: "Pro",
                  planNameAr: "برو",
                  status: "active",
                  startDate: "2026-12-01",
                  endDate: "2026-12-31",
                  includesFinancial: true,
                  includesTracking: true,
                },
              ],
            },
            { id: "pr2", name: "Mona", phone: "+202", alternativePhone: null, image: null, children: [], subscriptions: [] },
          ];
        },
        count: async (args: Record<string, unknown>) => {
          countArgs = args;
          return 2;
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(prisma, "parent", { value: original, configurable: true });
  });

  it("returns the contract shape: children with organization names, the active subscription or null", async () => {
    const page = await parentsAdminService.list({ page: 1, limit: 20 });
    assert.deepEqual(page.pagination, { page: 1, limit: 20, total: 2, totalPages: 1 });
    assert.deepEqual(page.items[0], {
      id: "pr1",
      name: "Hassan",
      phone: "+201222222222",
      alternativePhone: "+201233333333",
      image: null,
      wallet: { amount: 75.5 },
      children: [
        { id: "s1", name: "Ahmed", studentCode: "STU-0001", walletBalance: 50, organizationName: "Future School", organizationNameAr: "مدرسة المستقبل" },
        { id: "s2", name: "Zed", studentCode: "STU-0002", walletBalance: 25.5, organizationName: null, organizationNameAr: null },
      ],
      subscription: {
        parentPlanId: "pp1",
        planName: "Pro",
        planNameAr: "برو",
        status: "active",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        includesFinancial: true,
        includesTracking: true,
      },
    });
    assert.equal(page.items[1]!.subscription, null);
    assert.equal(page.items[1]!.alternativePhone, null);
    assert.equal((findManyArgs!.select as Record<string, unknown>).alternativePhone, true);
    // Only the active subscription with the latest endDate is loaded.
    const subSelect = (findManyArgs!.select as Record<string, Record<string, unknown>>).subscriptions!;
    assert.deepEqual(subSelect.where, { status: "active", endDate: { gte: getTodayDate() } });
    assert.equal(subSelect.take, 1);
  });

  it("search matches name or phone; hasActivePlan filters on the active rule", async () => {
    const today = getTodayDate();
    await parentsAdminService.list({ search: "+2012", hasActivePlan: "true" });
    assert.deepEqual(countArgs!.where, {
      OR: [{ name: { contains: "+2012" } }, { phone: { contains: "+2012" } }],
      subscriptions: { some: { status: "active", endDate: { gte: today } } },
    });
    await parentsAdminService.list({ hasActivePlan: "false" });
    assert.deepEqual(countArgs!.where, { subscriptions: { none: { status: "active", endDate: { gte: today } } } });
  });

  it("query validation", () => {
    assert.equal(adminParentListQuerySchema.safeParse({ hasActivePlan: "yes" }).success, false);
    assert.equal(adminParentListQuerySchema.safeParse({ hasActivePlan: "false", page: "1", limit: "20" }).success, true);
  });
});

describe("Super admin dashboard parentsNum (contract v1.3 §5.1)", () => {
  const names = ["organization", "vehicle", "driver", "student", "parent", "city"] as const;
  const originals: Record<string, unknown> = {};

  beforeEach(() => {
    for (const n of names) originals[n] = (prisma as unknown as Record<string, unknown>)[n];
    const count = (v: number) => ({ count: async () => v });
    Object.defineProperty(prisma, "organization", { value: count(3), configurable: true });
    Object.defineProperty(prisma, "vehicle", { value: count(4), configurable: true });
    Object.defineProperty(prisma, "driver", { value: count(5), configurable: true });
    Object.defineProperty(prisma, "student", { value: count(6), configurable: true });
    Object.defineProperty(prisma, "parent", { value: count(40), configurable: true });
    Object.defineProperty(prisma, "city", { value: { findMany: async () => [] }, configurable: true });
  });

  afterEach(() => {
    for (const n of names) Object.defineProperty(prisma, n, { value: originals[n], configurable: true });
  });

  it("summary gains parentsNum; other keys unchanged", async () => {
    const d = await dashboardService.getSuperAdminDashboard({});
    assert.deepEqual(d.summary, { organizationNum: 3, vehicleNum: 4, driverNum: 5, userNum: 6, parentsNum: 40, cities: [] });
  });
});
