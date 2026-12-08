import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { financialDepartmentsRepository } from "../../../src/modules/financial-departments/financial-departments.repository";
import {
  OUTSOURCE_LOCKED_MESSAGE,
  financialDepartmentsService,
} from "../../../src/modules/financial-departments/financial-departments.service";
import { createFinancialDepartmentSchema } from "../../../src/modules/financial-departments/financial-departments.schema";
import { payoutsService } from "../../../src/modules/payouts/payouts.service";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { seedFinance } from "../../helpers/finance-seed";

/** Contract v1.3 §6.1: /api/organization/financial-departments. */
describe("Financial departments (organization panel, contract v1.3 §6.1)", () => {
  let db: FakeFinanceDb;
  const orig = { findById: financialDepartmentsRepository.findById, findMany: financialDepartmentsRepository.findMany };
  const dept = (id: string) => db.t("FinancialDepartment").find((d) => d.id === id)!;

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
    // forTenant() is a Prisma extension; mirror its organization scoping on the fake.
    financialDepartmentsRepository.findById = ((organizationId: string, id: string) =>
      prisma.financialDepartment.findFirst({ where: { id, organizationId } })) as typeof orig.findById;
    financialDepartmentsRepository.findMany = (async (organizationId: string, opts: { skip: number; take: number }) => {
      const where = { organizationId };
      const [items, total] = await Promise.all([
        prisma.financialDepartment.findMany({ where, skip: opts.skip, take: opts.take }),
        prisma.financialDepartment.count({ where }),
      ]);
      return { items, total };
    }) as typeof orig.findMany;
  });
  afterEach(() => {
    Object.assign(financialDepartmentsRepository, orig);
    db.uninstall();
  });

  it("create: password hashed and never returned; wallet starts at 0; wallet keys in the body are ignored", async () => {
    const body = createFinancialDepartmentSchema.parse({
      name: "Library",
      nameAr: "مكتبة",
      phone: "+201000000099",
      password: "secret1",
      isOutsource: true,
      wallet: { availableBalance: 999 },
      availableBalance: 999,
    });
    const out = await financialDepartmentsService.create("oA", body);
    assert.deepEqual(out.wallet, { availableBalance: 0, pendingPayout: 0 });
    assert.ok(!("password" in out));
    const row = dept(out.id);
    assert.equal(row.organizationId, "oA");
    assert.ok(await bcrypt.compare("secret1", row.password));
    assert.equal(new Prisma.Decimal(row.availableBalance).toFixed(2), "0.00");
  });

  it("create / update: 409 when the phone is already used by another department", async () => {
    const base = { name: "X", nameAr: "س", password: "secret1", isOutsource: false };
    await assert.rejects(() => financialDepartmentsService.create("oA", { ...base, phone: "+201000000003" }), ConflictError);
    await assert.rejects(() => financialDepartmentsService.update("oA", "dIn", { phone: "+201000000002" }), ConflictError);
  });

  it("isolation: another organization's department is 404 for get, update, delete and list", async () => {
    await assert.rejects(() => financialDepartmentsService.getById("oA", "dB"), NotFoundError);
    await assert.rejects(() => financialDepartmentsService.update("oA", "dB", { name: "hack" }), NotFoundError);
    await assert.rejects(() => financialDepartmentsService.remove("oA", "dB"), NotFoundError);
    const list = await financialDepartmentsService.list("oA", {});
    assert.deepEqual(list.items.map((d) => d.id).sort(), ["dIn", "dOut"]);
    assert.equal(dept("dB").name, "Nile Shop");
  });

  it("update: password optional and re-hashed; isOutsource changes only without a pending payout (409)", async () => {
    await financialDepartmentsService.update("oA", "dIn", { password: "newpass" });
    assert.ok(await bcrypt.compare("newpass", dept("dIn").password));

    dept("dIn").availableBalance = new Prisma.Decimal(100);
    await payoutsService.request({ panel: "organization", id: "oA" }, "dIn", { amount: 40 }, "organization");
    await assert.rejects(
      () => financialDepartmentsService.update("oA", "dIn", { isOutsource: true }),
      (e: unknown) => e instanceof ConflictError && e.message === OUTSOURCE_LOCKED_MESSAGE
    );
    assert.equal(dept("dIn").isOutsource, false);
    // Same value is not a change.
    const same = await financialDepartmentsService.update("oA", "dIn", { isOutsource: false, name: "Market 2" });
    assert.equal(same.name, "Market 2");
    // Once nothing is pending, it can change.
    dept("dIn").pendingPayout = new Prisma.Decimal(0);
    const out = await financialDepartmentsService.update("oA", "dIn", { isOutsource: true });
    assert.equal(out.isOutsource, true);
  });

  it("update: the conditional update still refuses when a payout slips in after the pre-check", async () => {
    const original = financialDepartmentsRepository.setOutsourceIfNoPending;
    financialDepartmentsRepository.setOutsourceIfNoPending = (async (tx: Prisma.TransactionClient, org: string, id: string, v: boolean) => {
      dept(id).pendingPayout = new Prisma.Decimal(5); // a payout committed meanwhile
      return original(tx, org, id, v);
    }) as typeof original;
    try {
      await assert.rejects(() => financialDepartmentsService.update("oA", "dIn", { isOutsource: true, name: "Y" }), ConflictError);
      assert.equal(dept("dIn").isOutsource, false);
      assert.equal(dept("dIn").name, "Market", "the whole update rolled back");
    } finally {
      financialDepartmentsRepository.setOutsourceIfNoPending = original;
    }
  });

  it("delete: 409 with products, with a balance, with a pending payout; an empty department is deleted", async () => {
    await assert.rejects(() => financialDepartmentsService.remove("oA", "dIn"), ConflictError); // has products
    db.seed("FinancialDepartment", [
      { id: "dEmpty", organizationId: "oA", name: "E", nameAr: "ف", phone: "+2019", password: "x", isOutsource: false },
    ]);
    dept("dEmpty").availableBalance = new Prisma.Decimal("0.01");
    await assert.rejects(() => financialDepartmentsService.remove("oA", "dEmpty"), ConflictError);
    dept("dEmpty").availableBalance = new Prisma.Decimal(0);
    dept("dEmpty").pendingPayout = new Prisma.Decimal(3);
    await assert.rejects(() => financialDepartmentsService.remove("oA", "dEmpty"), ConflictError);
    dept("dEmpty").pendingPayout = new Prisma.Decimal(0);
    assert.deepEqual(await financialDepartmentsService.remove("oA", "dEmpty"), {});
    assert.equal(db.t("FinancialDepartment").some((d) => d.id === "dEmpty"), false);
  });
});
