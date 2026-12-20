import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { IdempotencyHandle } from "../../../src/core/middlewares/idempotency.middleware";
import { addDriverRevenueSchema, driverWalletsService } from "../../../src/modules/driver-wallets/driver-wallets.service";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money } from "../../helpers/finance-seed";

const D = (v: string | number) => new Prisma.Decimal(v);
const notFound = (err: unknown) => err instanceof AppError && err.statusCode === 404 && err.message === "Driver not found";
const actor = { panel: "organization" as const, id: "abA" };

/** An idempotency handle like the middleware's: the key row is inserted inside the business transaction. */
function handle(key: string): IdempotencyHandle & { finished: Array<[number, unknown]> } {
  const finished: Array<[number, unknown]> = [];
  return {
    scope: "organization:abA",
    key,
    endpoint: "POST /api/organization/drivers/drvA/wallet",
    requestHash: "h",
    finished,
    async begin(tx) {
      await tx.idempotencyKey.create({
        data: { scope: "organization:abA", key, endpoint: this.endpoint, requestHash: "h", expiresAt: new Date(Date.now() + 1000) },
      });
    },
    async finish(_tx, status, body) {
      finished.push([status, body]);
    },
  };
}

describe("Driver wallets (contract v1.7 §20)", () => {
  let db: FakeFinanceDb;
  const driver = (id: string) => db.t("Driver").find((d) => d.id === id)!;
  const rows = (driverId: string) => db.t("DriverWalletTransaction").filter((r) => r.driverId === driverId);
  const audits = () => db.t("AuditLog");

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    db.seed("Organization", [
      { id: "abA", name: "Fast Bus", status: "active" },
      { id: "abB", name: "Safe Ride", status: "active" },
    ]);
    db.seed("Driver", [
      { id: "drvA", organizationId: "abA", name: "Hassan", type: "driver", walletBalance: D("10.00") },
      { id: "coordA", organizationId: "abA", name: "Samir", type: "coordinator" },
      { id: "drvB", organizationId: "abB", name: "Karim", type: "driver" },
    ]);
    db.seed("DriverWalletTransaction", [{ driverId: "drvA", amount: D("10.00"), note: "opening" }]);
  });
  afterEach(() => db.uninstall());

  it("get: the balance as a number; a coordinator or another organization's driver → 404", async () => {
    assert.deepEqual(await driverWalletsService.get("abA", "drvA"), { driverId: "drvA", balance: 10 });
    assert.deepEqual(await driverWalletsService.get("abB", "drvB"), { driverId: "drvB", balance: 0 });
    await assert.rejects(driverWalletsService.get("abA", "coordA"), notFound);
    await assert.rejects(driverWalletsService.get("abA", "drvB"), notFound);
    await assert.rejects(driverWalletsService.get("abA", "nope"), notFound);
  });

  it("addRevenue: credits the wallet, stores a row and an audit entry in one transaction", async () => {
    const res = await driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: 25.5, note: "Week 1" });
    assert.deepEqual([res.driverId, res.balance, res.note], ["drvA", 35.5, "Week 1"]);
    assert.equal(typeof res.createdAt, "string");
    assert.equal(money(driver("drvA").walletBalance), "35.50");
    assert.deepEqual(rows("drvA").map((r) => [money(r.amount), r.note]), [["10.00", "opening"], ["25.50", "Week 1"]]);

    assert.equal(audits().length, 1);
    const audit = audits()[0]!;
    assert.deepEqual(
      [audit.actorPanel, audit.actorId, audit.action, audit.entityType, audit.entityId],
      ["organization", "abA", "driver.revenue", "driver", "drvA"]
    );
    assert.deepEqual([audit.before, audit.after], [{ walletBalance: "10.00" }, { walletBalance: "35.50", amount: "25.50" }]);
  });

  it("an empty or missing note is stored as null", async () => {
    assert.equal((await driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: 1, note: "" })).note, null);
    assert.equal((await driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: 1 })).note, null);
  });

  it("balance always equals the sum of the wallet rows, also with concurrent credits", async () => {
    await Promise.all(
      ["0.10", "0.20", "33.33", "7.07", "100.00"].map((a) =>
        driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: Number(a) })
      )
    );
    const sum = rows("drvA").reduce((s, r) => s.add(r.amount), D(0));
    assert.equal(money(driver("drvA").walletBalance), "150.70");
    assert.equal(money(sum), "150.70");
  });

  it("a coordinator, another organization's driver or an unknown id → 404; nothing is written", async () => {
    for (const [org, id] of [["abA", "coordA"], ["abA", "drvB"], ["abA", "nope"]] as const) {
      await assert.rejects(driverWalletsService.addRevenue(actor, org, id, { amount: 5 }), notFound);
    }
    assert.deepEqual(
      [money(driver("drvB").walletBalance), money(driver("coordA").walletBalance), rows("drvB").length, audits().length],
      ["0.00", "0.00", 0, 0]
    );
  });

  it("a failure after the credit rolls everything back", async () => {
    db.failOn = "auditLog.createMany";
    await assert.rejects(driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: 5 }), /forced failure/);
    assert.deepEqual([money(driver("drvA").walletBalance), rows("drvA").length, audits().length], ["10.00", 1, 0]);
  });

  it("idempotency: the response is stored with 201; the same key again writes nothing", async () => {
    const h = handle("key-0001");
    const res = await driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: 5 }, h);
    assert.deepEqual(h.finished, [[201, { message: "success", data: res }]]);

    await assert.rejects(driverWalletsService.addRevenue(actor, "abA", "drvA", { amount: 5 }, handle("key-0001")), {
      code: "P2002",
    });
    assert.deepEqual([money(driver("drvA").walletBalance), rows("drvA").length, audits().length], ["15.00", 2, 1]);
  });

  it("schema: amount > 0 with at most 2 decimals; note up to 500 characters", () => {
    for (const ok of [{ amount: 0.01 }, { amount: 99.99, note: "x" }, { amount: 1, note: null }]) {
      assert.ok(addDriverRevenueSchema.safeParse(ok).success, JSON.stringify(ok));
    }
    for (const bad of [{ amount: 0 }, { amount: -1 }, { amount: 1.001 }, { amount: "5" }, {}, { amount: 1, note: "x".repeat(501) }]) {
      assert.equal(addDriverRevenueSchema.safeParse(bad).success, false, JSON.stringify(bad));
    }
  });
});
