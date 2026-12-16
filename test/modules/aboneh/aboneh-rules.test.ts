import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { ABONEH_PERMISSIONS } from "../../../src/config/constants";
import { AppError } from "../../../src/core/errors/app-error";
import { platformFeeOf, riderOfOrganizationWhere, schoolOrganizationWhere } from "../../../src/modules/aboneh/aboneh-membership";
import { createAbonehSchema } from "../../../src/modules/aboneh/aboneh-organizations.schema";
import { resolveBilling } from "../../../src/modules/aboneh/aboneh-organizations.service";
import { resolveAbonehStudents } from "../../../src/modules/aboneh/aboneh-trip-students";
import { createRideOfferSchema } from "../../../src/modules/ride-offers/ride-offers.schema";
import { rolesService } from "../../../src/modules/roles/roles.service";
import { tripsService } from "../../../src/modules/trips/trips.service";

const D = (v: number | string) => new Prisma.Decimal(v);
const fieldsOf = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof AppError);
    assert.equal(err.statusCode, 400);
    return err.errors.map((e) => e.field).sort();
  }
  return [];
};
const is = (status: number, field?: string) => (err: unknown) =>
  err instanceof AppError && err.statusCode === status && (!field || err.errors[0]?.field === field);

describe("v1.7 §19 billing", () => {
  it("each model needs its own fields and refuses those of the other", () => {
    assert.deepEqual(fieldsOf(() => resolveBilling({ billingModel: "fixed" })), ["fixedAmount", "fixedPeriod"]);
    assert.deepEqual(fieldsOf(() => resolveBilling({ billingModel: "percentage" })), ["percentage"]);
    assert.deepEqual(fieldsOf(() => resolveBilling({ billingModel: "percentage", percentage: 10, fixedAmount: 5 })), ["fixedAmount"]);
    assert.deepEqual(
      fieldsOf(() => resolveBilling({ billingModel: "fixed", fixedPeriod: "annual", fixedAmount: 5, percentage: 1 })),
      ["percentage"]
    );
  });

  it("PUT keeps the stored values, and changing the model clears the old ones", () => {
    const stored = { billingModel: "fixed" as const, fixedPeriod: "monthly" as const, fixedAmount: D(900), percentage: null };
    const kept = resolveBilling({ fixedAmount: 950 }, stored);
    assert.deepEqual([kept.fixedPeriod, kept.fixedAmount?.toNumber()], ["monthly", 950]);
    const changed = resolveBilling({ billingModel: "percentage", percentage: 10 }, stored);
    assert.deepEqual([changed.fixedPeriod, changed.fixedAmount, changed.percentage?.toNumber()], [null, null, 10]);
    assert.deepEqual(fieldsOf(() => resolveBilling({ billingModel: "percentage" }, stored)), ["percentage"]);
  });

  it("planId and the school collection fields are refused", () => {
    const body = {
      name: "a", nameAr: "a", email: "a@b.com", phone: "+201000000000", address: "a", addressAr: "a", password: "123456",
      cityId: "c", countryId: "c", status: "active", billingModel: "percentage", percentage: 10,
    };
    assert.equal(createAbonehSchema.safeParse(body).success, true);
    for (const extra of [{ planId: "p" }, { orgTypeId: "t" }, { cuttingDate: 1 }, { dueDuration: 1 }, { collectDate: 1 }, { orgCollectCash: true }]) {
      const res = createAbonehSchema.safeParse({ ...body, ...extra });
      assert.equal(res.error?.issues[0]?.path[0], Object.keys(extra)[0]);
    }
    assert.equal(createAbonehSchema.safeParse({ ...body, percentage: 101 }).success, false);
  });

  it("platform fee: price * percentage / 100, rounded to cents; none for the fixed model", () => {
    assert.equal(platformFeeOf(D("99.99"), { billingModel: "percentage", percentage: D("12.5") }).platformFee?.toFixed(2), "12.50");
    assert.equal(platformFeeOf(D(500), { billingModel: "fixed", percentage: null }).platformFee, null);
  });
});

describe("v1.7 organization kinds", () => {
  it("the school filter keeps types whose code is null", () => {
    assert.deepEqual(schoolOrganizationWhere, { orgType: { OR: [{ code: null }, { code: { not: "aboneh" } }] } });
  });

  it("a student rides with their own organization or an accepted Aboneh", () => {
    assert.deepEqual(riderOfOrganizationWhere("o1").OR, [
      { organizationId: "o1" },
      { abonehSubscriptions: { some: { organizationId: "o1", status: "accepted" } } },
    ]);
  });

  it("assignable permissions depend on the kind of organization", () => {
    const names = (aboneh: boolean) => rolesService.getAssignablePermissions("o1", aboneh).map((p) => p.name);
    assert.ok(names(false).includes("financial_departments") && !names(false).includes("subscription_requests"));
    assert.ok(names(true).includes("ride_offers") && !names(true).includes("student_transfers"));
    assert.deepEqual(ABONEH_PERMISSIONS.find((p) => p.name === "students")?.actions, ["view"]);
  });
});

describe("v1.7 §20 trips", () => {
  const input = { students: [] } as unknown as Parameters<typeof tripsService.create>[1];

  it("price is required on an Aboneh trip and refused on a school trip", async () => {
    await assert.rejects(tripsService.create("ab1", input, true), is(400, "price"));
    await assert.rejects(tripsService.create("o1", { ...input, price: 5 }, false), is(400, "price"));
  });

  it("subscribers omitted from the list stay; a child without a subscription is refused", async () => {
    const tx = {
      abonehSubscription: { findMany: async () => [{ studentId: "s1", tripId: "t1" }, { studentId: "s2", tripId: "t1" }, { studentId: "s3", tripId: null }] },
      tripStudent: { findMany: async () => [{ studentId: "s1", pickupPointId: null }, { studentId: "s2", pickupPointId: "p2" }] },
    } as unknown as Prisma.TransactionClient;
    const resolve = (students: Array<{ studentId: string; pickupPointId: string | null }>) =>
      resolveAbonehStudents(tx, { organizationId: "ab1", tripId: "t1", students });

    assert.deepEqual(await resolve([{ studentId: "s1", pickupPointId: "p1" }, { studentId: "s3", pickupPointId: null }]), [
      { studentId: "s1", pickupPointId: "p1" },
      { studentId: "s3", pickupPointId: null },
      { studentId: "s2", pickupPointId: "p2" },
    ]);
    await assert.rejects(resolve([{ studentId: "stranger", pickupPointId: null }]), is(400, "students"));
  });
});

describe("v1.7 §22 ride offer body", () => {
  it("checks the date, the time, the coordinates and the price", () => {
    const body = {
      studentId: "s1", pickup: { address: "a", lat: 30, lng: 31 }, destination: { address: "b", lat: 30, lng: 31 },
      suggestedPrice: 80, date: "2026-12-20", time: "07:15",
    };
    assert.equal(createRideOfferSchema.safeParse(body).success, true);
    for (const bad of [{ date: "2026-02-30" }, { time: "24:00" }, { suggestedPrice: 0 }, { pickup: { address: "a", lat: 91, lng: 0 } }]) {
      assert.equal(createRideOfferSchema.safeParse({ ...body, ...bad }).success, false, JSON.stringify(bad));
    }
  });
});
