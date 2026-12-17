import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import jwt from "jsonwebtoken";
import app from "../../src/app";
import { env } from "../../src/config/env";
import { _resetIdempotencyInFlight } from "../../src/core/middlewares/idempotency.middleware";
import { fileStorage } from "../../src/core/utils/file-storage";
import { FakeFinanceDb } from "../helpers/fake-finance-db";
import { money, seedFinance } from "../helpers/finance-seed";

/**
 * Phase 3 over HTTP through the real Express app on the in-memory database:
 * the financial panel (login, logout, panel isolation), the Pro gate, the
 * permissions and the idempotent /pay.
 */
const sign = (payload: Record<string, unknown>) => jwt.sign({ jti: `j-${Math.random()}`, ...payload }, env.JWT_SECRET, { expiresIn: "1h" });

const tokens = {
  financial: sign({ sub: "dIn", panel: "financial", organizationId: "oA" }),
  financialOut: sign({ sub: "dOut", panel: "financial", organizationId: "oA" }),
  parentPro: sign({ sub: "par1", panel: "parent" }),
  parentFree: sign({ sub: "par2", panel: "parent" }),
  org: sign({ sub: "oA", panel: "organization", organizationId: "oA" }),
  orgLimited: sign({ sub: "adm-org", panel: "organization", organizationId: "oA" }),
  superView: sign({ sub: "sa-view", panel: "superadmin" }),
  superFull: sign({ sub: "sa-full", panel: "superadmin" }),
  driver: sign({ sub: "drv", panel: "driver", organizationId: "oA" }),
};

describe("Phase 3 routes over HTTP", () => {
  let server: Server;
  let base: string;
  let db: FakeFinanceDb;

  before(async () => {
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(async () => {
    await new Promise((r) => server.close(r));
  });

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
    _resetIdempotencyInFlight();
    db.t("FinancialDepartment").find((d) => d.id === "dIn")!.password = bcrypt.hashSync("123456", 4);
    db.seed("Admin", [
      { id: "sa-view", organizationId: null, role: { permissions: [{ resource: "payouts", actions: ["view"] }] } },
      { id: "sa-full", organizationId: null, role: { permissions: [] } },
      {
        id: "adm-org",
        organizationId: "oA",
        organization: { status: "active" },
        role: { permissions: [{ resource: "students", actions: ["view"] }] },
      },
    ]);
  });
  afterEach(() => db.uninstall());

  async function req(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.headers ?? {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  }

  it("login: generic 401 for an unknown phone or a wrong password; success returns the §8.1 user and a financial token", async () => {
    const unknown = await req("POST", "/api/financial/login", { body: { phone: "+2000", password: "123456" } });
    const wrong = await req("POST", "/api/financial/login", { body: { phone: "+201000000001", password: "nope" } });
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    assert.equal(unknown.body.message, wrong.body.message);

    db.t("Organization").find((o) => o.id === "oA")!.logo = "organizations/oA.png";
    const ok = await req("POST", "/api/financial/login", { body: { phone: "+201000000001", password: "123456" } });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.user, {
      id: "dIn",
      name: "Market",
      nameAr: "ماركت",
      phone: "+201000000001",
      logo: null,
      isOutsource: false,
      organization: { id: "oA", name: "Future School", nameAr: "مدرسة المستقبل", logo: fileStorage.getPublicUrl("organizations/oA.png") },
    });
    const decoded = jwt.decode(ok.body.data.token) as Record<string, unknown>;
    assert.deepEqual([decoded.sub, decoded.panel, decoded.organizationId], ["dIn", "financial", "oA"]);

    const profile = await req("GET", "/api/financial/profile", { token: ok.body.data.token });
    assert.equal(profile.status, 200);
    assert.deepEqual(profile.body.data, ok.body.data.user);
  });

  it("logout revokes the token (then 401); an inactive organization locks the department out", async () => {
    const login = await req("POST", "/api/financial/login", { body: { phone: "+201000000001", password: "123456" } });
    const token = login.body.data.token as string;
    assert.equal((await req("POST", "/api/financial/logout", { token })).status, 200);
    assert.equal(db.t("RevokedToken")[0]!.panel, "financial");
    assert.equal((await req("GET", "/api/financial/profile", { token })).status, 401);

    db.t("Organization").find((o) => o.id === "oA")!.status = "inActive";
    assert.equal((await req("GET", "/api/financial/profile", { token: tokens.financial })).status, 401);
    assert.equal((await req("POST", "/api/financial/login", { body: { phone: "+201000000001", password: "123456" } })).status, 403);
  });

  it("panel isolation: a financial token is 403 on every other panel and every other token is 403 on /api/financial", async () => {
    assert.equal((await req("GET", "/api/financial/profile")).status, 401);
    for (const path of ["/api/parents/profile", "/api/organization/dashboard", "/api/superadmin/payouts", "/api/drivers/trips"]) {
      assert.equal((await req("GET", path, { token: tokens.financial })).status, 403, path);
    }
    for (const t of [tokens.parentPro, tokens.org, tokens.superFull]) {
      assert.equal((await req("GET", "/api/financial/profile", { token: t })).status, 403);
      assert.equal((await req("POST", "/api/financial/pay", { token: t, body: {} })).status, 403);
    }
  });

  it("PUT /profile cannot change isOutsource (strict body → 400)", async () => {
    const r = await req("PUT", "/api/financial/profile", { token: tokens.financial, body: { isOutsource: true } });
    assert.equal(r.status, 400);
    const ok = await req("PUT", "/api/financial/profile", { token: tokens.financial, body: { name: "Market 2" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.name, "Market 2");
  });

  it("POST /pay: 400 without a valid body or Idempotency-Key; same key replays the stored response; another body → 422", async () => {
    const body = { studentCode: "STU-0001", items: [{ productId: "pJuice", variationId: "vSmall", quantity: 2 }] };
    assert.equal((await req("POST", "/api/financial/pay", { token: tokens.financial, body: { ...body, items: [] } })).status, 400);
    assert.equal(
      (await req("POST", "/api/financial/pay", { token: tokens.financial, body: { ...body, items: [{ ...body.items[0], quantity: 0 }] } })).status,
      400
    );
    assert.equal((await req("POST", "/api/financial/pay", { token: tokens.financial, body: { ...body, extra: 1 } })).status, 400);
    const noKey = await req("POST", "/api/financial/pay", { token: tokens.financial, body });
    assert.equal(noKey.status, 400);
    assert.equal(noKey.body.errors[0].field, "Idempotency-Key");

    const headers = { "Idempotency-Key": "pay-key-0001" };
    const first = await req("POST", "/api/financial/pay", { token: tokens.financial, body, headers });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.total, 20.2);
    assert.equal(first.body.data.studentWalletBalance, 29.8);

    const replay = await req("POST", "/api/financial/pay", { token: tokens.financial, body, headers });
    assert.equal(replay.status, 201);
    assert.equal(replay.headers.get("idempotent-replay"), "true");
    assert.deepEqual(replay.body, JSON.parse(JSON.stringify(first.body)));
    assert.equal(money(db.t("Student").find((s) => s.id === "s1")!.walletBalance), "29.80", "charged once");
    assert.equal(db.t("Purchase").length, 1);

    const other = await req("POST", "/api/financial/pay", {
      token: tokens.financial,
      body: { ...body, items: [{ ...body.items[0], quantity: 1 }] },
      headers,
    });
    assert.equal(other.status, 422);

    // A failed payment stores no key: the same key can be retried after fixing the cause.
    const failKey = { "Idempotency-Key": "pay-key-0002" };
    const tooMuch = { studentCode: "STU-0001", items: [{ productId: "pJuice", variationId: "vLarge", quantity: 3 }] };
    assert.equal((await req("POST", "/api/financial/pay", { token: tokens.financial, body: tooMuch, headers: failKey })).status, 400);
    assert.equal(db.t("IdempotencyKey").length, 1);
  });

  it("POST /pay/scan and /pay/reject: strict body, financial token only", async () => {
    for (const path of ["/api/financial/pay/scan", "/api/financial/pay/reject"]) {
      assert.equal((await req("POST", path, { token: tokens.org, body: { studentCode: "STU-0001" } })).status, 403);
      assert.equal((await req("POST", path, { token: tokens.financial, body: {} })).status, 400);
      assert.equal((await req("POST", path, { token: tokens.financial, body: { studentCode: "STU-0001", extra: 1 } })).status, 400);
      assert.equal((await req("POST", path, { token: tokens.financial, body: { studentCode: "STU-0003" } })).status, 404);
    }
    const scan = await req("POST", "/api/financial/pay/scan", { token: tokens.financial, body: { studentCode: "STU-0001" } });
    assert.equal(scan.status, 200);
    assert.equal(scan.body.data.student.id, "s1");
    const reject = await req("POST", "/api/financial/pay/reject", { token: tokens.financial, body: { studentCode: "STU-0001" } });
    assert.equal(reject.status, 200);
    assert.deepEqual(reject.body.data, {});
    assert.equal(db.t("Purchase").length, 0);
  });

  it("department payouts: 403 for a non-outsource department with the contract message; an outsource one can request", async () => {
    const r = await req("POST", "/api/financial/payouts", { token: tokens.financial, body: { amount: 1 } });
    assert.equal(r.status, 403);
    assert.equal(r.body.message, "The organization requests payouts for this department");
    db.t("FinancialDepartment").find((d) => d.id === "dOut")!.availableBalance = new Prisma.Decimal(100);
    const ok = await req("POST", "/api/financial/payouts", { token: tokens.financialOut, body: { amount: 40, note: "w1" } });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.requestedBy, "department");
    const wallet = await req("GET", "/api/financial/wallet", { token: tokens.financialOut });
    assert.deepEqual(wallet.body.data, { availableBalance: 60, pendingPayout: 40 });
    const tx = await req("GET", "/api/financial/wallet/transactions", { token: tokens.financialOut });
    assert.deepEqual(tx.body.data.items.map((t: { type: string; amount: number }) => [t.type, t.amount]), [["payoutHold", -40]]);
  });

  it("super admin payouts: view-only role cannot approve (403); reject needs a reason (400); full access decides", async () => {
    db.t("FinancialDepartment").find((d) => d.id === "dOut")!.availableBalance = new Prisma.Decimal(100);
    const p = await req("POST", "/api/financial/payouts", { token: tokens.financialOut, body: { amount: 30 } });
    assert.equal((await req("GET", "/api/superadmin/payouts?status=pending", { token: tokens.superView })).body.data.items.length, 1);
    assert.equal((await req("POST", `/api/superadmin/payouts/${p.body.data.id}/approve`, { token: tokens.superView })).status, 403);
    assert.equal((await req("POST", `/api/superadmin/payouts/${p.body.data.id}/reject`, { token: tokens.superFull, body: {} })).status, 400);
    const ok = await req("POST", `/api/superadmin/payouts/${p.body.data.id}/approve`, { token: tokens.superFull });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.status, "approved");
    assert.equal((await req("POST", `/api/superadmin/payouts/${p.body.data.id}/approve`, { token: tokens.superFull })).status, 409);
  });

  it("organization permissions: financial_departments and payouts are checked", async () => {
    assert.equal((await req("GET", "/api/organization/financial-departments", { token: tokens.orgLimited })).status, 403);
    assert.equal((await req("POST", "/api/organization/financial-departments/dIn/payouts", { token: tokens.orgLimited, body: { amount: 1 } })).status, 403);
    assert.equal((await req("POST", "/api/organization/financial-departments", { token: tokens.org, body: { name: "x" } })).status, 400);
  });

  it("parent Pro gate: wallet, departments, blocks and purchases need financial access (403 Pro plan required)", async () => {
    for (const path of ["/api/parents/wallet?studentId=s1", "/api/parents/departments", "/api/parents/blocks?studentId=s1", "/api/parents/purchases?studentId=s1", "/api/parents/wallet/transactions?studentId=s1"]) {
      const r = await req("GET", path, { token: tokens.parentFree });
      assert.equal(r.status, 403, path);
      assert.equal(r.body.message, "Pro plan required");
      assert.equal((await req("GET", path, { token: tokens.parentPro })).status, 200, path);
    }
    assert.equal((await req("POST", "/api/parents/wallet/charge", { token: tokens.parentFree, body: {} })).status, 403);
    assert.equal((await req("POST", "/api/parents/blocks", { token: tokens.parentFree, body: {} })).status, 403);
  });

  it("v1.6 §17 over HTTP: PUT/GET /purchase-limits (Pro gate), the sale above the limit returns data and a retry with the same key works", async () => {
    const put = (token: string, body: unknown) => req("PUT", "/api/parents/purchase-limits", { token, body });
    assert.equal((await put(tokens.parentFree, { studentId: "s1", dailyLimit: 15 })).status, 403);
    assert.equal((await put(tokens.parentPro, { studentId: "s1" })).status, 400);
    assert.equal((await put(tokens.parentPro, { studentId: "s2", dailyLimit: 15 })).status, 404);
    assert.deepEqual((await put(tokens.parentPro, { studentId: "s1", dailyLimit: 15 })).body.data, { studentId: "s1", dailyLimit: 15, spentToday: 0, remaining: 15 });
    assert.equal((await req("GET", "/api/parents/purchase-limits", { token: tokens.parentPro })).status, 400);

    const sale = {
      token: tokens.financial,
      body: { studentCode: "STU-0001", items: [{ productId: "pJuice", variationId: "vSmall", quantity: 2 }] },
      headers: { "Idempotency-Key": "pay-limit-01" },
    };
    const refused = await req("POST", "/api/financial/pay", sale);
    assert.equal(refused.status, 400);
    assert.deepEqual(refused.body, {
      message: "Daily limit exceeded",
      errors: [{ field: "items", message: "Daily limit exceeded" }],
      data: { dailyLimit: 15, spentToday: 0, remaining: 15 },
    });
    await put(tokens.parentPro, { studentId: "s1", dailyLimit: null });
    assert.equal((await req("POST", "/api/financial/pay", sale)).status, 201);
    const history = await req("GET", "/api/parents/purchases?studentId=s1", { token: tokens.parentPro });
    assert.deepEqual(history.body.data.items.map((p: { status: string }) => p.status).sort(), ["accepted", "rejected"]);
  });

  it("v1.6 §15 over HTTP: every import route exists before /:id, needs create, and checks the body", async () => {
    const org = ["students", "drivers", "coordinators", "vehicles", "pickup-points", "admin"].map((r) => `/api/organization/${r}/import`);
    const sa = ["country", "city", "organization/type", "vehicle/type", "organization", "admin"].map((r) => `/api/superadmin/${r}/import`);
    for (const path of org) {
      assert.equal((await req("POST", path, { token: tokens.orgLimited, body: { rows: [{}] } })).status, 403, path);
      assert.equal((await req("POST", path, { token: tokens.org, body: { rows: [] } })).status, 400, path);
      const r = await req("POST", path, { token: tokens.org, body: { rows: [{}] } });
      assert.equal(r.status, 200, path);
      assert.deepEqual([r.body.data.created, r.body.data.failed[0].row], [0, 1], path);
    }
    for (const path of sa) {
      assert.equal((await req("POST", path, { token: tokens.superView, body: { rows: [{}] } })).status, 403, path);
    }
  });

  it("GET /{resource}/template: an xlsx download before /:id, with the import permission", async () => {
    const get = (path: string, token: string) => fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal((await get("/api/organization/drivers/template", tokens.orgLimited)).status, 403);
    assert.equal((await get("/api/superadmin/country/template", tokens.superView)).status, 403);
    const res = await get("/api/organization/drivers/template", tokens.org);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type")!, /spreadsheetml\.sheet/);
    assert.equal(res.headers.get("content-disposition"), 'attachment; filename="drivers-template.xlsx"');
    assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString(), "PK");
  });

  it("parent purchases: history of a linked child with snapshots; 404 for another child", async () => {
    await req("POST", "/api/financial/pay", {
      token: tokens.financial,
      body: { studentCode: "STU-0001", items: [{ productId: "pChips", variationId: "vChips", quantity: 2 }] },
      headers: { "Idempotency-Key": "pay-key-0003" },
    });
    const r = await req("GET", "/api/parents/purchases?studentId=s1", { token: tokens.parentPro });
    assert.equal(r.status, 200);
    const [item] = r.body.data.items;
    assert.equal(item.total, 14.5);
    assert.deepEqual(item.department, { id: "dIn", name: "Market", nameAr: "ماركت" });
    assert.deepEqual(item.items[0], { productName: "Chips", productNameAr: "شيبسي", variationName: "Bag", variationNameAr: "كيس", quantity: 2, unitPrice: 7.25, lineTotal: 14.5 });
    assert.equal((await req("GET", "/api/parents/purchases?studentId=s2", { token: tokens.parentPro })).status, 404);
    assert.equal((await req("GET", "/api/parents/purchases", { token: tokens.parentPro })).status, 400);
  });

  it("dashboard and reports: dates required; totals for the range", async () => {
    assert.equal((await req("GET", "/api/financial/dashboard", { token: tokens.financial })).status, 400);
    await req("POST", "/api/financial/pay", {
      token: tokens.financial,
      body: { studentCode: "STU-0001", items: [{ productId: "pJuice", variationId: "vSmall", quantity: 1 }, { productId: "pChips", variationId: "vChips", quantity: 1 }] },
      headers: { "Idempotency-Key": "pay-key-0004" },
    });
    const today = new Date().toISOString().slice(0, 10);
    const range = `startDate=2026-01-01&endDate=2999-12-31`;
    const dash = await req("GET", `/api/financial/dashboard?${range}`, { token: tokens.financial });
    assert.deepEqual(dash.body.data, { salesTotal: 17.35, ordersCount: 1, availableBalance: 17.35, pendingPayout: 0, productsCount: 3, categoriesCount: 2 });
    const rep = await req("GET", `/api/financial/reports?${range}`, { token: tokens.financial });
    assert.equal(rep.body.data.totalSales, 17.35);
    assert.deepEqual(rep.body.data.byCategory.map((c: { name: string; total: number }) => [c.name, c.total]), [["Drinks", 10.1], ["Snacks", 7.25]]);
    assert.equal(rep.body.data.byProduct.length, 2);
    const empty = await req("GET", `/api/financial/reports?startDate=2020-01-01&endDate=2020-01-02`, { token: tokens.financial });
    assert.deepEqual(empty.body.data, { totalSales: 0, ordersCount: 0, byCategory: [], byProduct: [] });
    assert.equal((await req("GET", `/api/financial/reports?startDate=${today}&endDate=2020-01-01`, { token: tokens.financial })).status, 400);
  });
});
