import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import jwt from "jsonwebtoken";
import app from "../../src/app";
import { env } from "../../src/config/env";
import { prisma } from "../../src/prisma/client";
import { computePaymobProcessedHmac } from "../../src/services/paymob/paymob-hmac";

/**
 * HTTP-level checks of the Phase 1 routes through the real Express app
 * (panel isolation, permissions, route mounting, callback auth and body limit).
 * Prisma models are stubbed; no MySQL and no Paymob.
 */

function sign(payload: Record<string, unknown>) {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: "1h" });
}

const parentToken = sign({ sub: "par-1", panel: "parent", jti: "jp" });
const superToken = sign({ sub: "sa-1", panel: "superadmin", jti: "js" });
const orgToken = sign({ sub: "org-1", panel: "organization", organizationId: "org-1", jti: "jo" });

describe("Phase 1 routes over HTTP", () => {
  let server: Server;
  let base: string;
  const stubbed = ["revokedToken", "parent", "admin", "organization", "parentSubscription", "parentPlan", "payment"] as const;
  const originals: Record<string, unknown> = {};
  let superPermissions: Array<{ resource: string; actions: string[] }> = [];

  before(async () => {
    for (const n of stubbed) originals[n] = (prisma as unknown as Record<string, unknown>)[n];
    const def = (n: string, value: unknown) => Object.defineProperty(prisma, n, { value, configurable: true });
    def("revokedToken", { findUnique: async () => null });
    def("parent", { findUnique: async () => ({ id: "par-1" }) });
    def("admin", { findFirst: async () => ({ id: "sa-1", role: { permissions: superPermissions } }) });
    def("organization", { findUnique: async () => ({ id: "org-1", status: "active" }) });
    def("parentSubscription", { findFirst: async () => null, count: async () => 0 });
    def("parentPlan", { findMany: async () => [], count: async () => 0 });
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    for (const n of stubbed) Object.defineProperty(prisma, n, { value: originals[n], configurable: true });
    await new Promise((r) => server.close(r));
  });

  afterEach(() => {
    superPermissions = [];
  });

  async function req(method: string, path: string, opts: { token?: string; body?: unknown; raw?: string } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      ...(opts.raw !== undefined ? { body: opts.raw } : opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  it("parent endpoints work for a parent token; GET /subscription → data: null without a plan", async () => {
    const r = await req("GET", "/api/parents/subscription", { token: parentToken });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { message: "success", data: null });
    assert.equal((await req("GET", "/api/parents/parent-plans", { token: parentToken })).status, 200);
  });

  it("panel isolation: other tokens get 403 on the new parent routes, parents get 403 on super admin routes", async () => {
    for (const path of ["/api/parents/subscription", "/api/parents/parent-plans", "/api/parents/payments/x"]) {
      assert.equal((await req("GET", path, { token: superToken })).status, 403, path);
      assert.equal((await req("GET", path, { token: orgToken })).status, 403, path);
    }
    for (const path of ["/api/superadmin/parent-plans", "/api/superadmin/parents"]) {
      assert.equal((await req("GET", path, { token: parentToken })).status, 403, path);
      assert.equal((await req("GET", path, { token: orgToken })).status, 403, path);
    }
  });

  it("no token → 401", async () => {
    assert.equal((await req("GET", "/api/parents/subscription")).status, 401);
    assert.equal((await req("POST", "/api/parents/subscribe", { body: {} })).status, 401);
    assert.equal((await req("GET", "/api/superadmin/parent-plans")).status, 401);
  });

  it("super admin permissions: parent_plans and parents are separate resources", async () => {
    superPermissions = [{ resource: "parents", actions: ["view"] }];
    assert.equal((await req("GET", "/api/superadmin/parent-plans", { token: superToken })).status, 403);
    superPermissions = [{ resource: "parent_plans", actions: ["view"] }];
    assert.equal((await req("GET", "/api/superadmin/parent-plans", { token: superToken })).status, 200);
    assert.equal((await req("POST", "/api/superadmin/parent-plans", { token: superToken, body: {} })).status, 403);
  });

  it("validation runs before the service (400)", async () => {
    assert.equal((await req("POST", "/api/parents/subscribe", { token: parentToken, body: { parentPlanId: "pp1" } })).status, 400);
    assert.equal(
      (await req("POST", "/api/parents/payments", { token: parentToken, body: { purpose: "subscription", parentPlanId: "pp1", amount: 1 } })).status,
      400
    );
  });

  it("public Paymob callback: no auth, invalid HMAC → 401, valid → handled, body over 64kb → 413", async () => {
    const saved = { mode: env.paymentMode, secret: env.paymob.hmacSecret };
    (env as { paymentMode: string }).paymentMode = "paymob";
    env.paymob.hmacSecret = "http-test-secret";
    try {
      const obj = { id: 1, amount_cents: 100, currency: "EGP", success: false, pending: false, order: { id: 1, merchant_order_id: "none" } };
      const bad = await req("POST", "/api/payments/paymob/processed?hmac=deadbeef", { body: { type: "TRANSACTION", obj } });
      assert.equal(bad.status, 401);
      // valid signature, declined transaction → 200 without touching any payment
      Object.defineProperty(prisma, "payment", {
        configurable: true,
        value: { findUnique: async () => null, findFirst: async () => null },
      });
      const hmac = computePaymobProcessedHmac(obj, "http-test-secret");
      const good = await req("POST", `/api/payments/paymob/processed?hmac=${hmac}`, { body: { type: "TRANSACTION", obj } });
      assert.equal(good.status, 200);
      const big = await req("POST", "/api/payments/paymob/processed?hmac=x", { raw: JSON.stringify({ pad: "x".repeat(70 * 1024) }) });
      assert.equal(big.status, 413);
    } finally {
      (env as { paymentMode: string }).paymentMode = saved.mode;
      env.paymob.hmacSecret = saved.secret;
    }
  });
});
