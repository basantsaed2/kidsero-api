import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ConflictError } from "../../../src/core/errors/app-error";
import { prisma } from "../../../src/prisma/client";
import { plansService } from "../../../src/modules/plans/plans.service";

/** School plans (contract v1.4 §10). Prisma models are stubbed. */
describe("School plans (contract v1.4 §10)", () => {
  const orig = { plan: prisma.plan, organization: prisma.organization };
  const def = (n: string, value: unknown) => Object.defineProperty(prisma, n, { value, configurable: true });
  afterEach(() => {
    def("plan", orig.plan);
    def("organization", orig.organization);
  });

  it("GET /plan/select: every plan as { id, name, nameAr }, unpaginated, sorted by name", async () => {
    let args: Record<string, unknown> = {};
    def("plan", {
      findMany: async (a: Record<string, unknown>) => {
        args = a;
        return [{ id: "p1", name: "Basic", nameAr: "أساسي" }];
      },
    });
    assert.deepEqual(await plansService.listForSelect(), [{ id: "p1", name: "Basic", nameAr: "أساسي" }]);
    assert.deepEqual(args.select, { id: true, name: true, nameAr: true });
    assert.equal(args.take, undefined);
    assert.equal(args.skip, undefined);
  });

  it("DELETE /plan/{id}: 409 while an organization uses it; deleted otherwise", async () => {
    let deleted = 0;
    let inUse = 1;
    def("plan", { findUnique: async () => ({ id: "p1" }), delete: async () => (deleted++, { id: "p1" }) });
    def("organization", { count: async () => inUse });
    await assert.rejects(plansService.remove("p1"), (e: unknown) => e instanceof ConflictError && e.statusCode === 409);
    assert.equal(deleted, 0);
    inUse = 0;
    await plansService.remove("p1");
    assert.equal(deleted, 1);
  });

  it("GET /plan/subscribers: returns subscribers with their plan and organizations without a plan", async () => {
    def("organization", {
      findMany: async (args: { where?: { planId?: unknown } }) => {
        if (args.where?.planId === null) {
          return [{ id: "org-2", name: "No Plan School", nameAr: "مدرسة بدون باقة", email: "no@school.test", phone: "010", logo: null, status: "active" }];
        }
        return [
          {
            id: "org-1",
            name: "Subscribed School",
            nameAr: "مدرسة مشتركة",
            email: "sub@school.test",
            phone: "011",
            logo: null,
            status: "active",
            plan: {
              id: "p1",
              name: "Pro",
              nameAr: "برو",
              pricePerStudent: 10,
              pricePerVehicle: 50,
              features: ["Tracking"],
              featuresAr: ["تتبع"],
              freeStudentLimit: 5,
              freeVehicleLimit: 1,
            },
          },
        ];
      },
    });

    const result = await plansService.listSubscribers();
    assert.equal(result.subscribers.length, 1);
    assert.equal(result.subscribers[0]!.id, "org-1");
    assert.equal(result.subscribers[0]!.plan?.name, "Pro");
    assert.equal(result.organizationsWithoutPlan.length, 1);
    assert.equal(result.organizationsWithoutPlan[0]!.id, "org-2");
  });

  it("POST /subscribers/assign-plan: assigns a plan to an organization (404 if missing)", async () => {
    let orgExists = false;
    let planExists = true;
    def("organization", {
      findUnique: async () => (orgExists ? { id: "org-1" } : null),
      update: async () => ({
        id: "org-1",
        name: "Green School",
        nameAr: "مدرسة الخضراء",
        email: "g@school.test",
        phone: "010",
        logo: null,
        status: "active",
        plan: {
          id: "p1",
          name: "Pro",
          nameAr: "برو",
          pricePerStudent: 10,
          pricePerVehicle: 50,
          features: ["Tracking"],
          featuresAr: ["تتبع"],
          freeStudentLimit: 5,
          freeVehicleLimit: 1,
        },
      }),
    });
    def("plan", { findUnique: async () => (planExists ? { id: "p1" } : null) });

    await assert.rejects(() => plansService.assignPlan({ organizationId: "org-1", planId: "p1" }), /Organization not found/);
    orgExists = true;
    planExists = false;
    await assert.rejects(() => plansService.assignPlan({ organizationId: "org-1", planId: "p1" }), /Plan not found/);
    planExists = true;
    const assigned = await plansService.assignPlan({ organizationId: "org-1", planId: "p1" });
    assert.equal(assigned.id, "org-1");
    assert.equal(assigned.plan?.id, "p1");
  });
});
