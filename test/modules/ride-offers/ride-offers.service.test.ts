import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { rideOffersService } from "../../../src/modules/ride-offers/ride-offers.service";
import { getTodayDate } from "../../../src/modules/trips/trip-dates";
import { tripsRepository } from "../../../src/modules/trips/trips.repository";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money, seedFinance } from "../../helpers/finance-seed";

const D = (v: string | number) => new Prisma.Decimal(v);
const is = (status: number, message?: string, field?: string) => (err: unknown) => {
  assert.ok(err instanceof AppError, String(err));
  assert.equal(err.statusCode, status);
  if (message) assert.equal(err.message, message);
  if (field) assert.deepEqual(err.errors.map((e) => e.field), [field]);
  return true;
};

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Reply id → status (replies created in the same millisecond have no fixed order). */
const statuses = (list: Array<{ id: string; status: string }>) => Object.fromEntries(list.map((r) => [r.id, r.status]));

const today = getTodayDate();
const tomorrow = addDays(today, 1);
const yesterday = addDays(today, -1);

const body = (overrides: Record<string, unknown> = {}) => ({
  studentId: "s1",
  pickup: { address: "Home", lat: 30.05, lng: 31.24 },
  destination: { address: "Club", lat: 30.07, lng: 31.3 },
  suggestedPrice: 80,
  date: tomorrow,
  time: "07:15",
  ...overrides,
});

/**
 * seedFinance (schools oA/oB, child s1 of par1 + par2, s2 of par3) plus three Aboneh
 * organizations: abA (percentage 12.5), abB (fixed), abOff (inactive), each with a driver
 * and a vehicle; abA also has a coordinator.
 */
function seedAboneh(db: FakeFinanceDb) {
  seedFinance(db);
  db.seed("Organization", [
    { id: "abA", name: "Fast Bus", nameAr: "باص سريع", status: "active", billingModel: "percentage", percentage: D("12.50") },
    { id: "abB", name: "Safe Ride", nameAr: "رحلة آمنة", status: "active", billingModel: "fixed", percentage: null },
    { id: "abOff", name: "Closed Co", nameAr: "شركة مغلقة", status: "inActive", billingModel: "fixed", percentage: null },
  ]);
  db.seed("Driver", [
    { id: "drvA", organizationId: "abA", name: "Hassan", type: "driver" },
    { id: "coordA", organizationId: "abA", name: "Samir", type: "coordinator" },
    { id: "drvB", organizationId: "abB", name: "Karim", type: "driver" },
    { id: "drvOff", organizationId: "abOff", name: "Old", type: "driver" },
  ]);
  db.seed("Vehicle", [
    { id: "vehA", organizationId: "abA", busNum: "A-1", maxSeats: 14 },
    { id: "vehB", organizationId: "abB", busNum: "B-1", maxSeats: 20 },
    { id: "vehOff", organizationId: "abOff", busNum: "X-1", maxSeats: 10 },
  ]);
}

describe("Ride offers (contract v1.7 §22)", () => {
  let db: FakeFinanceDb;
  const origFindDriver = tripsRepository.findDriverInOrg;
  const origFindVehicle = tripsRepository.findVehicleInOrg;

  const offers = () => db.t("RideOffer");
  const replies = () => db.t("RideOfferReply");
  const subs = () => db.t("AbonehSubscription");
  const reply = (org: string, driverId: string, vehicleId: string, offerId: string, price = 90) =>
    rideOffersService.reply(org, offerId, { price, driverId, vehicleId, note: "AC bus" });

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedAboneh(db);
    // forTenant() is a Prisma extension; mirror its organization scoping on the fake.
    tripsRepository.findDriverInOrg = ((organizationId: string, id: string, type: "driver" | "coordinator") =>
      prisma.driver.findFirst({ where: { id, organizationId, type }, select: { id: true } })) as typeof origFindDriver;
    tripsRepository.findVehicleInOrg = ((organizationId: string, id: string) =>
      prisma.vehicle.findFirst({ where: { id, organizationId }, select: { id: true } })) as typeof origFindVehicle;
  });
  afterEach(() => {
    tripsRepository.findDriverInOrg = origFindDriver;
    tripsRepository.findVehicleInOrg = origFindVehicle;
    db.uninstall();
  });

  describe("create", () => {
    it("stores an open offer for a linked child and returns it with no replies", async () => {
      const offer = await rideOffersService.create("par1", body());
      assert.deepEqual(
        [offer.status, offer.suggestedPrice, offer.date, offer.time, offer.student, offer.replies],
        ["open", 80, tomorrow, "07:15", { id: "s1", name: "Ahmed" }, []]
      );
      assert.deepEqual(offer.pickup, { address: "Home", lat: 30.05, lng: 31.24 });
      assert.equal(money(offers()[0]!.suggestedPrice), "80.00");
    });

    it("today is allowed; a past date → 400 on date; a child that is not linked → 404", async () => {
      assert.equal((await rideOffersService.create("par1", body({ date: today }))).status, "open");
      await assert.rejects(rideOffersService.create("par1", body({ date: yesterday })), is(400, "Validation failed", "date"));
      await assert.rejects(rideOffersService.create("par3", body()), is(404, "Child not found"));
      assert.equal(offers().length, 1);
    });
  });

  describe("reply", () => {
    it("an Aboneh organization replies once with its own driver and vehicle", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const r = await reply("abA", "drvA", "vehA", id, 95.5);
      assert.deepEqual(
        [r.price, r.note, r.status, r.from, r.organization, r.driver, r.vehicle],
        [95.5, "AC bus", "pending", "organization", { id: "abA", name: "Fast Bus", nameAr: "باص سريع" },
          { id: "drvA", name: "Hassan" }, { id: "vehA", busNum: "A-1", maxSeats: 14 }]
      );
      await assert.rejects(reply("abA", "drvA", "vehA", id), is(409, "This organization already replied to this offer"));
      assert.equal(replies().length, 1);
    });

    it("another organization's driver or vehicle, or a coordinator → 400 per field; nothing stored", async () => {
      const { id } = await rideOffersService.create("par1", body());
      await assert.rejects(reply("abA", "drvB", "vehB", id), (err: unknown) => {
        assert.ok(err instanceof AppError && err.statusCode === 400);
        assert.deepEqual(err.errors.map((e) => e.field), ["driverId", "vehicleId"]);
        return true;
      });
      await assert.rejects(reply("abA", "coordA", "vehA", id), is(400, "Validation failed", "driverId"));
      assert.equal(replies().length, 0);
    });

    it("unknown offer → 404 (before the field errors); a closed or past offer → 409", async () => {
      await assert.rejects(reply("abA", "drvB", "vehB", "nope"), is(404, "Ride offer not found"));
      const [past] = db.seed("RideOffer", [{ ...rowOf(yesterday), status: "open" }]);
      await assert.rejects(reply("abA", "drvA", "vehA", past!.id), is(409, "This ride offer is closed"));
      const [accepted] = db.seed("RideOffer", [{ ...rowOf(tomorrow), status: "accepted" }]);
      await assert.rejects(reply("abA", "drvA", "vehA", accepted!.id), is(409, "This ride offer is closed"));
    });
  });

  describe("lists", () => {
    it("the parent sees only their own offers, filtered by child, newest first; a past open offer reads closed", async () => {
      const [old] = db.seed("RideOffer", [{ ...rowOf(yesterday), createdAt: new Date("2026-01-01") }]);
      await rideOffersService.create("par1", body());
      db.seed("RideOffer", [{ ...rowOf(tomorrow), parentId: "par3", studentId: "s2" }]);

      const mine = await rideOffersService.listForParent("par1", {});
      assert.equal(mine.items.length, 2);
      assert.deepEqual(mine.items.map((o) => o.status), ["open", "closed"]);
      assert.equal(mine.items[1]!.id, old!.id);
      assert.equal((await rideOffersService.listForParent("par1", { studentId: "s2" })).items.length, 0);
      assert.equal((await rideOffersService.listForParent("par3", {})).items.length, 1);
    });

    it("an organization sees open future offers and the ones it answered, with only its own reply", async () => {
      const a = await rideOffersService.create("par1", body());
      const b = await rideOffersService.create("par1", body({ date: today }));
      await reply("abA", "drvA", "vehA", a.id, 90);
      await reply("abB", "drvB", "vehB", a.id, 70);
      db.seed("RideOffer", [rowOf(yesterday)]); // past and unanswered: hidden
      // An offer abA answered and the parent accepted stays in abA's list.
      const [done] = db.seed("RideOffer", [{ ...rowOf(yesterday), status: "accepted" }]);
      db.seed("RideOfferReply", [{ offerId: done!.id, organizationId: "abA", driverId: "drvA", vehicleId: "vehA", price: D(60), status: "accepted" }]);

      const list = await rideOffersService.listForOrganization("abA", {});
      const byId = new Map(list.items.map((o) => [o.id, o]));
      assert.deepEqual(new Set(byId.keys()), new Set([a.id, b.id, done!.id]));
      assert.equal(byId.get(a.id)!.myReply?.price, 90);
      assert.equal(byId.get(b.id)!.myReply, null);
      assert.equal(byId.get(done!.id)!.status, "accepted");
      assert.ok(!("student" in byId.get(a.id)!), "the child is not shown to organizations");
    });
  });

  describe("accept", () => {
    it("accepts the reply, declines the others and creates an accepted subscription with the platform fee", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const ra = await reply("abA", "drvA", "vehA", id, 99.99);
      const rb = await reply("abB", "drvB", "vehB", id, 70);

      const offer = await rideOffersService.acceptReply("par1", id, ra.id);
      assert.equal(offer.status, "accepted");
      assert.deepEqual(statuses(offer.replies), { [ra.id]: "accepted", [rb.id]: "declined" });
      assert.equal(subs().length, 1);
      const sub = subs()[0]!;
      assert.deepEqual(
        [sub.organizationId, sub.studentId, sub.parentId, sub.rideOfferId, sub.driverId, sub.vehicleId, sub.status],
        ["abA", "s1", "par1", id, "drvA", "vehA", "accepted"]
      );
      assert.deepEqual([money(sub.price), money(sub.feePercentage), money(sub.platformFee)], ["99.99", "12.50", "12.50"]);
      assert.ok(sub.decidedAt instanceof Date);

      // The offer is closed now: no second accept, no new reply.
      await assert.rejects(rideOffersService.acceptReply("par1", id, rb.id), is(409, "This ride offer is closed"));
      await assert.rejects(reply("abOff", "drvOff", "vehOff", id), is(409, "This ride offer is closed"));
    });

    it("a fixed-billing organization gets no platform fee", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const rb = await reply("abB", "drvB", "vehB", id, 70);
      await rideOffersService.acceptReply("par1", id, rb.id);
      assert.deepEqual([subs()[0]!.feePercentage, subs()[0]!.platformFee], [null, null]);
    });

    it("another parent's offer or an unknown reply → 404; a rejected reply → 409", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const ra = await reply("abA", "drvA", "vehA", id);
      await assert.rejects(rideOffersService.acceptReply("par3", id, ra.id), is(404, "Ride offer not found"));
      await assert.rejects(rideOffersService.acceptReply("par1", id, "nope"), is(404, "Reply not found"));
      await rideOffersService.rejectReply("par1", id, ra.id);
      await assert.rejects(rideOffersService.acceptReply("par1", id, ra.id), is(409, "This reply is no longer pending"));
      assert.equal(subs().length, 0);
    });

    it("a reply whose organization became inactive, or whose driver was deleted → 409, nothing changes", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const [off] = db.seed("RideOfferReply", [{ offerId: id, organizationId: "abOff", driverId: "drvOff", vehicleId: "vehOff", price: D(50) }]);
      const [noDriver] = db.seed("RideOfferReply", [{ offerId: id, organizationId: "abB", driverId: null, vehicleId: "vehB", price: D(55) }]);
      for (const r of [off!, noDriver!]) {
        await assert.rejects(rideOffersService.acceptReply("par1", id, r.id), is(409, "This reply is no longer available"));
      }
      assert.equal(offers()[0]!.status, "open");
      assert.deepEqual(replies().map((r) => r.status), ["pending", "pending"]);
      assert.equal(subs().length, 0);
    });

    it("the child was unlinked after the offer → 404 and the transaction rolls back", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const ra = await reply("abA", "drvA", "vehA", id);
      db.tables.ParentStudent = db.t("ParentStudent").filter((l) => !(l.parentId === "par1" && l.studentId === "s1"));
      await assert.rejects(rideOffersService.acceptReply("par1", id, ra.id), is(404, "Child not found"));
      assert.deepEqual([offers()[0]!.status, replies()[0]!.status, subs().length], ["open", "pending", 0]);
    });
  });

  describe("reject", () => {
    it("rejects one pending reply; the offer stays open and other replies are untouched", async () => {
      const { id } = await rideOffersService.create("par1", body());
      const ra = await reply("abA", "drvA", "vehA", id);
      const rb = await reply("abB", "drvB", "vehB", id);
      const offer = await rideOffersService.rejectReply("par1", id, ra.id);
      assert.equal(offer.status, "open");
      assert.deepEqual(statuses(offer.replies), { [ra.id]: "rejected", [rb.id]: "pending" });
      await assert.rejects(rideOffersService.rejectReply("par1", id, ra.id), is(409, "This reply is no longer pending"));
    });

    it("another parent's offer or a reply of another offer → 404", async () => {
      const a = await rideOffersService.create("par1", body());
      const b = await rideOffersService.create("par1", body());
      const ra = await reply("abA", "drvA", "vehA", a.id);
      await assert.rejects(rideOffersService.rejectReply("par3", a.id, ra.id), is(404, "Ride offer not found"));
      await assert.rejects(rideOffersService.rejectReply("par1", b.id, ra.id), is(404, "Reply not found"));
      assert.equal(replies()[0]!.status, "pending");
    });
  });
});

/** A raw ride_offers row of par1 / s1 for seeding. */
function rowOf(date: string) {
  return {
    parentId: "par1",
    studentId: "s1",
    pickupAddress: "Home",
    pickupLat: 30,
    pickupLng: 31,
    destinationAddress: "Club",
    destinationLat: 30.1,
    destinationLng: 31.1,
    suggestedPrice: D(80),
    date,
    time: "07:00",
  };
}
