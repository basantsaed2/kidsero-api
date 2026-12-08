import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../../src/core/errors/app-error";
import {
  ORG_REQUESTS_PAYOUTS_MESSAGE,
  PAYOUT_NOT_PENDING_MESSAGE,
  payoutsService,
} from "../../../src/modules/payouts/payouts.service";
import { financialDepartmentsRepository } from "../../../src/modules/financial-departments/financial-departments.repository";
import { reconcile } from "../../../src/modules/ledger/reconcile";
import { prisma } from "../../../src/prisma/client";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money, seedFinance } from "../../helpers/finance-seed";

const orgActor = { panel: "organization" as const, id: "oA" };
const admin = { panel: "superadmin" as const, id: "sa-1" };

/** Contract v1.3 §5.4, §6.1, §8.6: payout state machine. */
describe("Payouts (contract v1.3 §5.4, §6.1, §8.6)", () => {
  let db: FakeFinanceDb;
  const originalFindById = financialDepartmentsRepository.findById;
  const dept = (id: string) => db.t("FinancialDepartment").find((d) => d.id === id)!;

  /** Gives a department money the legal way: a sale ledger row (as /pay would). */
  function credit(id: string, amount: string) {
    const d = dept(id);
    d.availableBalance = new Prisma.Decimal(d.availableBalance).add(amount);
    db.seed("Purchase", [{ id: `pu-${id}-${amount}`, departmentId: id, studentId: "s1", total: new Prisma.Decimal(amount) }]);
    db.seed("DepartmentTransaction", [{ departmentId: id, type: "sale", amount: new Prisma.Decimal(amount), referenceId: `pu-${id}-${amount}` }]);
    db.seed("WalletTransaction", [{ studentId: "s1", type: "purchase", amount: new Prisma.Decimal(amount), purchaseId: `pu-${id}-${amount}` }]);
    db.seed("WalletTransaction", [{ studentId: "s1", type: "charge", amount: new Prisma.Decimal(amount), paymentId: `chg-${id}-${amount}` }]);
  }

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
    credit("dIn", "800.00");
    credit("dOut", "300.00");
    // forTenant() is a Prisma extension; mirror its scoping on the fake.
    financialDepartmentsRepository.findById = ((organizationId: string, id: string) =>
      prisma.financialDepartment.findFirst({ where: { id, organizationId } })) as typeof financialDepartmentsRepository.findById;
  });
  afterEach(() => {
    financialDepartmentsRepository.findById = originalFindById;
    db.uninstall();
  });

  it("organization request (not outsource): availableBalance → pendingPayout, pending payout, payoutHold, audit", async () => {
    const p = await payoutsService.request(orgActor, "dIn", { amount: 500.5, note: "Week 1" }, "organization");
    assert.equal(p.status, "pending");
    assert.equal(p.amount, 500.5);
    assert.equal(p.requestedBy, "organization");
    assert.equal(p.note, "Week 1");
    assert.deepEqual(p.financialDepartment, { id: "dIn", name: "Market", nameAr: "ماركت", isOutsource: false });
    assert.deepEqual(p.organization, { id: "oA", name: "Future School", nameAr: "مدرسة المستقبل" });
    assert.equal(p.decidedAt, null);
    assert.equal(p.rejectReason, null);

    assert.equal(money(dept("dIn").availableBalance), "299.50");
    assert.equal(money(dept("dIn").pendingPayout), "500.50");
    const hold = db.t("DepartmentTransaction").find((t) => t.type === "payoutHold")!;
    assert.deepEqual([money(hold.amount), hold.referenceId], ["-500.50", p.id]);
    assert.deepEqual(
      db.t("AuditLog").map((a) => a.action),
      ["payout.request", "department.payoutHold"]
    );
    assert.deepEqual(db.t("AuditLog")[1]!.before, { availableBalance: "800.00", pendingPayout: "0.00" });
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("403 when the wrong side requests: the organization for an outsource department, the department app for a non-outsource one", async () => {
    await assert.rejects(() => payoutsService.request(orgActor, "dOut", { amount: 10 }, "organization"), ForbiddenError);
    await assert.rejects(
      () => payoutsService.request({ panel: "financial", id: "dIn" }, "dIn", { amount: 10 }, "department"),
      (e: unknown) => e instanceof ForbiddenError && e.message === ORG_REQUESTS_PAYOUTS_MESSAGE
    );
    const p = await payoutsService.request({ panel: "financial", id: "dOut" }, "dOut", { amount: 10 }, "department");
    assert.equal(p.requestedBy, "department");
  });

  it("400 when the amount is above the available balance; 404 for an unknown department", async () => {
    await assert.rejects(() => payoutsService.request(orgActor, "dIn", { amount: 800.01 }, "organization"), BadRequestError);
    await assert.rejects(() => payoutsService.request(orgActor, "nope", { amount: 1 }, "organization"), NotFoundError);
    assert.equal(db.t("Payout").length, 0);
  });

  it("concurrent requests never hold more than the available balance", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => payoutsService.request(orgActor, "dIn", { amount: 300 }, "organization"))
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
    assert.equal(money(dept("dIn").availableBalance), "200.00");
    assert.equal(money(dept("dIn").pendingPayout), "600.00");
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("approve: the amount leaves pendingPayout for good; decidedByAdminId stored; second decision 409", async () => {
    const p = await payoutsService.request(orgActor, "dIn", { amount: 500 }, "organization");
    const out = await payoutsService.approve(admin, p.id);
    assert.equal(out.status, "approved");
    assert.ok(out.decidedAt);
    assert.equal(money(dept("dIn").pendingPayout), "0.00");
    assert.equal(money(dept("dIn").availableBalance), "300.00");
    assert.equal(db.t("Payout")[0]!.decidedByAdminId, "sa-1");
    assert.ok(!("decidedByAdminId" in out), "not part of the contract object");

    await assert.rejects(
      () => payoutsService.reject(admin, p.id, "late"),
      (e: unknown) => e instanceof ConflictError && e.message === PAYOUT_NOT_PENDING_MESSAGE
    );
    await assert.rejects(() => payoutsService.approve(admin, p.id), ConflictError);
    await assert.rejects(() => payoutsService.approve(admin, "missing"), NotFoundError);
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("reject: the amount returns to availableBalance with a payoutRejected row and the reason", async () => {
    const p = await payoutsService.request(orgActor, "dIn", { amount: 250.25 }, "organization");
    const out = await payoutsService.reject(admin, p.id, "Amount does not match the sales report");
    assert.equal(out.status, "rejected");
    assert.equal(out.rejectReason, "Amount does not match the sales report");
    assert.equal(money(dept("dIn").availableBalance), "800.00");
    assert.equal(money(dept("dIn").pendingPayout), "0.00");
    const back = db.t("DepartmentTransaction").find((t) => t.type === "payoutRejected")!;
    assert.deepEqual([money(back.amount), back.referenceId], ["250.25", p.id]);
    assert.deepEqual(
      db.t("AuditLog").map((a) => a.action),
      ["payout.request", "department.payoutHold", "payout.reject", "department.payoutRejected"]
    );
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("approve and reject at the same time: exactly one wins, balances stay consistent", async () => {
    const p = await payoutsService.request(orgActor, "dIn", { amount: 100 }, "organization");
    const results = await Promise.allSettled([payoutsService.approve(admin, p.id), payoutsService.reject(admin, p.id, "no")]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.ok((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason instanceof ConflictError);
    assert.equal(money(dept("dIn").pendingPayout), "0.00");
    assert.deepEqual(await reconcile(prisma), []);
  });

  it("lists: super admin filters by status and organization; the organization and the department see only that department", async () => {
    const a = await payoutsService.request(orgActor, "dIn", { amount: 10 }, "organization");
    const b = await payoutsService.request({ panel: "financial", id: "dOut" }, "dOut", { amount: 20 }, "department");
    credit("dB", "50.00");
    const c = await payoutsService.request({ panel: "organization", id: "oB" }, "dB", { amount: 5 }, "organization");
    await payoutsService.approve(admin, a.id);

    const ids = (r: { items: Array<{ id: string }> }) => r.items.map((i) => i.id).sort();
    assert.deepEqual(ids(await payoutsService.listForAdmin({})), [a.id, b.id, c.id].sort());
    assert.deepEqual(ids(await payoutsService.listForAdmin({ status: "pending" })), [b.id, c.id].sort());
    assert.deepEqual(ids(await payoutsService.listForAdmin({ organizationId: "oB" })), [c.id]);
    assert.deepEqual(ids(await payoutsService.listForDepartment("dOut", {})), [b.id]);
    assert.deepEqual(ids(await payoutsService.listForOrganizationDepartment("oA", "dIn", {})), [a.id]);
    await assert.rejects(() => payoutsService.listForOrganizationDepartment("oA", "dB", {}), NotFoundError);
  });
});
