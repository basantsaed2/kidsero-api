import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import jwt from "jsonwebtoken";
import app from "../../src/app";
import { env } from "../../src/config/env";
import { prisma } from "../../src/prisma/client";
import { studentsService } from "../../src/modules/students/students.service";

/**
 * HTTP-level checks of the Phase 2 routes through the real Express app:
 * mounting, panel isolation, permissions, strict driver schemas and the
 * add-existing responses. Prisma is stubbed; no MySQL.
 */
function sign(payload: Record<string, unknown>) {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: "1h" });
}

const parentToken = sign({ sub: "par-1", panel: "parent", jti: "jp2" });
const driverToken = sign({ sub: "drv-1", panel: "driver", organizationId: "org-1", jti: "jd2" });
const orgToken = sign({ sub: "org-1", panel: "organization", organizationId: "org-1", jti: "jo2" });
const orgAdminToken = sign({ sub: "adm-1", panel: "organization", organizationId: "org-1", jti: "ja2" });

describe("Phase 2 routes over HTTP", () => {
  let server: Server;
  let base: string;
  const stubbed = ["revokedToken", "parent", "driver", "admin", "organization"] as const;
  const originals: Record<string, unknown> = {};
  const origAddExisting = studentsService.addExisting;
  let adminPermissions: Array<{ resource: string; actions: string[] }> = [];

  before(async () => {
    for (const n of stubbed) originals[n] = (prisma as unknown as Record<string, unknown>)[n];
    const def = (n: string, value: unknown) => Object.defineProperty(prisma, n, { value, configurable: true });
    def("revokedToken", { findUnique: async () => null });
    def("parent", { findUnique: async () => ({ id: "par-1" }) });
    def("driver", { findUnique: async () => ({ id: "drv-1", organizationId: "org-1", organization: { status: "active" } }) });
    def("admin", {
      findFirst: async () => ({ id: "adm-1", organization: { status: "active" }, role: { permissions: adminPermissions } }),
    });
    def("organization", { findUnique: async () => ({ id: "org-1", status: "active" }) });
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    for (const n of stubbed) Object.defineProperty(prisma, n, { value: originals[n], configurable: true });
    studentsService.addExisting = origAddExisting;
    await new Promise((r) => server.close(r));
  });

  afterEach(() => {
    adminPermissions = [];
    studentsService.addExisting = origAddExisting;
  });

  async function req(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  it("panel isolation on the new routes", async () => {
    const boarding = { tripId: "r", pickupPointId: "p", studentIds: [] };
    assert.equal((await req("POST", "/api/drivers/trip/pickup-point/boarding", { token: parentToken, body: boarding })).status, 403);
    assert.equal((await req("POST", "/api/drivers/trip/students/arrived-home", { token: orgToken, body: { tripId: "r", studentIds: ["s"] } })).status, 403);
    for (const path of ["/api/parents/attendance?studentId=s&date=2026-12-07", "/api/parents/transfer-requests"]) {
      assert.equal((await req("GET", path, { token: driverToken })).status, 403, path);
      assert.equal((await req("GET", path, { token: orgToken })).status, 403, path);
    }
    assert.equal((await req("POST", "/api/parents/transfer-requests/x/accept", { token: orgToken })).status, 403);
    assert.equal((await req("GET", "/api/organization/student-transfers", { token: parentToken })).status, 403);
    assert.equal((await req("DELETE", "/api/organization/student-transfers/x", { token: driverToken })).status, 403);
    assert.equal((await req("GET", "/api/parents/transfer-requests")).status, 401);
  });

  it("strict driver schemas → 400", async () => {
    const cases: Array<[string, unknown]> = [
      ["/api/drivers/trip/pickup-point/boarding", { tripId: "r", pickupPointId: "p" }],
      ["/api/drivers/trip/pickup-point/boarding", { tripId: "r", pickupPointId: "p", studentIds: ["s1", "s1"] }],
      ["/api/drivers/trip/pickup-point/boarding", { tripId: "r", pickupPointId: "p", studentIds: [], extra: 1 }],
      ["/api/drivers/trip/students/arrived-home", { tripId: "r", studentIds: [] }],
      ["/api/drivers/trip/start", { tripId: "r", foo: "bar" }],
      ["/api/drivers/trip/end", { tripId: "r", studentIds: [] }],
      ["/api/drivers/trip/pickup-point/complete", { tripId: "r", pickupPointId: "p", studentIds: [] }],
    ];
    for (const [path, body] of cases) {
      assert.equal((await req("POST", path, { token: driverToken, body })).status, 400, `${path} ${JSON.stringify(body)}`);
    }
  });

  it("parent GET /attendance: studentId and date are required", async () => {
    assert.equal((await req("GET", "/api/parents/attendance?studentId=s1", { token: parentToken })).status, 400);
    assert.equal((await req("GET", "/api/parents/attendance?date=2026-12-07", { token: parentToken })).status, 400);
    assert.equal((await req("GET", "/api/parents/attendance?studentId=s1&date=07-12-2026", { token: parentToken })).status, 400);
  });

  it("student-transfers permissions: student_transfers view / delete", async () => {
    adminPermissions = [{ resource: "students", actions: ["view", "create", "update", "delete"] }];
    assert.equal((await req("GET", "/api/organization/student-transfers", { token: orgAdminToken })).status, 403);
    assert.equal((await req("DELETE", "/api/organization/student-transfers/x", { token: orgAdminToken })).status, 403);
    assert.equal((await req("GET", "/api/organization/student-transfers?status=bad", { token: orgToken })).status, 400);
  });

  it("add-existing: 201 for both outcomes; a transfer uses the §6.3 message", async () => {
    const body = { studentId: "s1", grade: "5", classroom: "A", zoneId: "z9" };
    studentsService.addExisting = (async () => ({ kind: "transfer", data: { id: "tr1", status: "pending" } })) as unknown as typeof studentsService.addExisting;
    const t = await req("POST", "/api/organization/students/add-existing", { token: orgToken, body });
    assert.equal(t.status, 201);
    assert.deepEqual(t.body, { message: "Transfer request sent to the parent", data: { id: "tr1", status: "pending" } });

    studentsService.addExisting = (async () => ({ kind: "added", data: { id: "s1" } })) as unknown as typeof studentsService.addExisting;
    const a = await req("POST", "/api/organization/students/add-existing", { token: orgToken, body });
    assert.equal(a.status, 201);
    assert.deepEqual(a.body, { message: "success", data: { id: "s1" } });
  });
});
