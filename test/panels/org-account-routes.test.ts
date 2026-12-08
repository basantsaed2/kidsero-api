import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import app from "../../src/app";
import { env } from "../../src/config/env";
import { prisma } from "../../src/prisma/client";
import { fileStorage } from "../../src/core/utils/file-storage";

/**
 * Organization self-service extension over HTTP (not in contract v2):
 * PUT /api/organization/profile (owner only) and GET|PUT /api/organization/account.
 * Organizations and admins live in an in-memory fake on the shared prisma
 * client (unique emails enforced); file storage is faked. No MySQL.
 */

const HASH_OWNER = bcrypt.hashSync("owner-pass", 4);
const HASH_ADMIN = bcrypt.hashSync("admin-pass", 4);

interface OrgRow {
  id: string; name: string; nameAr: string; email: string; phone: string; address: string; addressAr: string;
  password: string; logo: string | null; cityId: string; countryId: string; orgTypeId: string; planId: string | null;
  orgCollectCash: boolean; status: "active" | "inActive"; cuttingDate: string | null; dueDuration: number | null; collectDate: string | null;
}
interface AdminRow { id: string; organizationId: string | null; name: string; email: string; password: string; roleId: string }

let orgs: Map<string, OrgRow>;
let admins: Map<string, AdminRow>;
let saved: string[];
let deleted: string[];
let failNextOrgUpdate = false;

const org = (id: string, email: string, logo: string | null): OrgRow => ({
  id, name: `Org ${id}`, nameAr: `منظمة ${id}`, email, phone: "0100", address: "Street", addressAr: "شارع",
  password: HASH_OWNER, logo, cityId: "c1", countryId: "k1", orgTypeId: "t1", planId: null,
  orgCollectCash: false, status: "active", cuttingDate: null, dueDuration: null, collectDate: null,
});

function seed() {
  orgs = new Map([
    ["o1", org("o1", "owner1@x.com", "organizations/old-logo.png")],
    ["o2", org("o2", "owner2@x.com", null)],
  ]);
  admins = new Map([
    ["a1", { id: "a1", organizationId: "o1", name: "Admin One", email: "a1@x.com", password: HASH_ADMIN, roleId: "r1" }],
    ["a1b", { id: "a1b", organizationId: "o1", name: "Admin Two", email: "a1b@x.com", password: HASH_ADMIN, roleId: "r1" }],
    ["a2", { id: "a2", organizationId: "o2", name: "Other Org Admin", email: "a2@x.com", password: HASH_ADMIN, roleId: "r2" }],
    ["sa", { id: "sa", organizationId: null, name: "Super", email: "super@x.com", password: HASH_ADMIN, roleId: "r0" }],
  ]);
  saved = [];
  deleted = [];
  failNextOrgUpdate = false;
}

const p2002 = () => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
const emailUsed = (email: string, self: { org?: string; admin?: string }) =>
  [...orgs.values()].some((o) => o.email === email && o.id !== self.org) ||
  [...admins.values()].some((a) => a.email === email && a.id !== self.admin);

const withRelations = (o: OrgRow) => ({
  ...o,
  city: { name: "Cairo", nameAr: "القاهرة" },
  country: { name: "Egypt", nameAr: "مصر" },
  orgType: { name: "School", nameAr: "مدرسة" },
  plan: null,
});
const withRole = (a: AdminRow) => ({
  ...a,
  role: { name: `Role ${a.roleId}`, nameAr: null, permissions: [] },
  organization: a.organizationId ? { status: orgs.get(a.organizationId)!.status } : null,
});

const fakes: Record<string, unknown> = {
  revokedToken: { findUnique: async () => null },
  settings: { findFirst: async () => null },
  organization: {
    findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
      const o = where.id ? orgs.get(where.id) : [...orgs.values()].find((x) => x.email === where.email);
      return o ? withRelations(o) : null;
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<OrgRow> }) => {
      if (failNextOrgUpdate) {
        failNextOrgUpdate = false;
        throw new Error("database down");
      }
      const o = orgs.get(where.id);
      if (!o) throw new Error("not found");
      if (data.email !== undefined && emailUsed(data.email, { org: o.id })) throw p2002();
      Object.assign(o, data);
      return withRelations(o);
    },
  },
  admin: {
    findFirst: async ({ where }: { where: { id: string; organizationId: string | null } }) => {
      const a = admins.get(where.id);
      return a && a.organizationId === where.organizationId ? withRole(a) : null;
    },
    findUnique: async ({ where }: { where: { email: string } }) => {
      const a = [...admins.values()].find((x) => x.email === where.email);
      return a ? withRole(a) : null;
    },
    updateMany: async ({ where, data }: { where: { id: string; organizationId: string }; data: Partial<AdminRow> }) => {
      const a = admins.get(where.id);
      if (!a || a.organizationId !== where.organizationId) return { count: 0 };
      if (data.email !== undefined && emailUsed(data.email, { admin: a.id })) throw p2002();
      Object.assign(a, data);
      return { count: 1 };
    },
  },
};

let seq = 0;
const sign = (sub: string, organizationId: string) =>
  jwt.sign({ sub, panel: "organization", organizationId, jti: `acc-${++seq}` }, env.JWT_SECRET, { expiresIn: "1h" });
const OWNER1 = () => sign("o1", "o1");
const OWNER2 = () => sign("o2", "o2");
const ADMIN1 = () => sign("a1", "o1");
const ADMIN2 = () => sign("a2", "o2");

const png = { fileName: "logo.png", mimeType: "image/png", base64: "iVBORw0KGgo=" };

describe("Organization profile and account (extension) over HTTP", () => {
  let server: Server;
  let base: string;
  const originals: Record<string, PropertyDescriptor | undefined> = {};

  before(async () => {
    for (const n of Object.keys(fakes)) {
      originals[n] = Object.getOwnPropertyDescriptor(prisma, n);
      Object.defineProperty(prisma, n, { value: fakes[n], configurable: true, writable: true });
    }
    Object.assign(fileStorage, {
      save: async () => {
        const path = `organizations/new-${saved.length + 1}.png`;
        saved.push(path);
        return path;
      },
      delete: async (p: string | null | undefined) => {
        if (p) deleted.push(p);
      },
    });
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    for (const n of Object.keys(fakes)) {
      const d = originals[n];
      if (d) Object.defineProperty(prisma, n, d);
      else delete (prisma as unknown as Record<string, unknown>)[n];
    }
    delete (fileStorage as unknown as Record<string, unknown>).save;
    delete (fileStorage as unknown as Record<string, unknown>).delete;
    await new Promise((r) => server.close(r));
  });

  beforeEach(seed);

  async function req(method: string, path: string, token: string, body?: unknown) {
    const res = await fetch(`${base}/api/organization${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, raw: text };
  }

  describe("PUT /profile", () => {
    it("owner edits persist; the response has the GET /profile shape and never a password", async () => {
      const before = await req("GET", "/profile", OWNER1());
      const r = await req("PUT", "/profile", OWNER1(), {
        name: "New Name", nameAr: "اسم", phone: "0111", address: "New St", addressAr: "شارع جديد",
      });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.body.data).sort(), Object.keys(before.body.data).sort());
      assert.equal(r.body.data.name, "New Name");
      assert.equal(r.body.data.addressAr, "شارع جديد");
      assert.equal(r.body.data.email, "owner1@x.com");
      assert.equal(orgs.get("o1")!.phone, "0111");
      assert.ok(!/password/i.test(r.raw));
      const again = await req("GET", "/profile", OWNER1());
      assert.equal(again.body.data.name, "New Name");
    });

    it("a sub-admin gets 403 (even with an invalid body); nothing changes", async () => {
      for (const body of [{ name: "Hack" }, { email: "x@x.com" }, {}]) {
        const r = await req("PUT", "/profile", ADMIN1(), body);
        assert.equal(r.status, 403);
        assert.equal(r.body.message, "Only the organization owner can edit the profile");
      }
      assert.equal(orgs.get("o1")!.name, "Org o1");
    });

    it("keys that are not editable → 400 with errors[].field; unknown keys → 400", async () => {
      const forbidden = { email: "n@x.com", status: "inActive", planId: "p1", cityId: "c2", countryId: "k2", orgTypeId: "t2",
        orgCollectCash: true, cuttingDate: "2026-01-01", dueDuration: 3, collectDate: "2026-01-02" };
      for (const [field, value] of Object.entries(forbidden)) {
        const r = await req("PUT", "/profile", OWNER1(), { name: "X", [field]: value });
        assert.equal(r.status, 400, field);
        assert.ok(r.body.errors.some((e: { field: string }) => e.field === field), field);
      }
      assert.equal((await req("PUT", "/profile", OWNER1(), { foo: 1 })).status, 400);
      assert.equal(orgs.get("o1")!.status, "active");
      assert.equal(orgs.get("o1")!.name, "Org o1");
    });

    it("logo: omitted or null keeps it; a FileUpload replaces it and deletes the old file after the save", async () => {
      await req("PUT", "/profile", OWNER1(), { name: "A" });
      await req("PUT", "/profile", OWNER1(), { logo: null });
      assert.equal(orgs.get("o1")!.logo, "organizations/old-logo.png");
      assert.deepEqual([saved, deleted], [[], []]);

      const r = await req("PUT", "/profile", OWNER1(), { logo: png });
      assert.equal(r.status, 200);
      assert.equal(orgs.get("o1")!.logo, "organizations/new-1.png");
      assert.ok(String(r.body.data.logo).endsWith("/uploads/organizations/new-1.png"));
      assert.deepEqual(deleted, ["organizations/old-logo.png"]);
    });

    it("logo: a failed save keeps the old file and removes the new one", async () => {
      failNextOrgUpdate = true;
      const r = await req("PUT", "/profile", OWNER1(), { logo: png });
      assert.equal(r.status, 500);
      assert.equal(orgs.get("o1")!.logo, "organizations/old-logo.png");
      assert.deepEqual(deleted, ["organizations/new-1.png"]);
    });

    it("password: currentPassword missing → 400, wrong → generic 400, < 6 chars → 400; right → hashed", async () => {
      const missing = await req("PUT", "/profile", OWNER1(), { password: "newpass1" });
      assert.equal(missing.status, 400);
      assert.ok(missing.body.errors.some((e: { field: string }) => e.field === "currentPassword"));
      const wrong = await req("PUT", "/profile", OWNER1(), { password: "newpass1", currentPassword: "nope" });
      assert.equal(wrong.status, 400);
      assert.equal(wrong.body.message, "Current password is incorrect");
      const short = await req("PUT", "/profile", OWNER1(), { password: "12345", currentPassword: "owner-pass" });
      assert.equal(short.status, 400);
      assert.equal(orgs.get("o1")!.password, HASH_OWNER);

      const ok = await req("PUT", "/profile", OWNER1(), { password: "newpass1", currentPassword: "owner-pass" });
      assert.equal(ok.status, 200);
      assert.ok(!/password|newpass1/i.test(ok.raw));
      assert.ok(await bcrypt.compare("newpass1", orgs.get("o1")!.password));
      assert.notEqual(orgs.get("o1")!.password, "newpass1");
    });

    it("isolation: each owner edits only its own organization", async () => {
      await req("PUT", "/profile", OWNER2(), { name: "Two" });
      assert.equal(orgs.get("o2")!.name, "Two");
      assert.equal(orgs.get("o1")!.name, "Org o1");
    });
  });

  describe("GET|PUT /account", () => {
    it("GET: owner and sub-admin see only their own account, without a password", async () => {
      const own = await req("GET", "/account", OWNER1());
      assert.equal(own.status, 200);
      assert.deepEqual(own.body.data, { id: "o1", name: "Org o1", email: "owner1@x.com", isOwner: true, roleId: null, roleName: null, roleNameAr: null });
      const adm = await req("GET", "/account", ADMIN1());
      assert.deepEqual(adm.body.data, { id: "a1", name: "Admin One", email: "a1@x.com", isOwner: false, roleId: "r1", roleName: "Role r1", roleNameAr: null });
      assert.ok(!/password/i.test(own.raw + adm.raw));
    });

    it("a sub-admin edits only its own row (name, email, password); role and organization never change", async () => {
      const r = await req("PUT", "/account", ADMIN1(), { name: "Renamed", email: "renamed@x.com", password: "fresh-pw", currentPassword: "admin-pass" });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.email, "renamed@x.com");
      assert.ok(!/password|fresh-pw/i.test(r.raw));
      const a1 = admins.get("a1")!;
      assert.equal(a1.name, "Renamed");
      assert.ok(await bcrypt.compare("fresh-pw", a1.password));
      assert.equal(admins.get("a1b")!.name, "Admin Two");
      assert.equal(admins.get("a2")!.name, "Other Org Admin");

      for (const [field, value] of [["roleId", "r2"], ["organizationId", "o2"], ["id", "a1b"]] as const) {
        const bad = await req("PUT", "/account", ADMIN1(), { [field]: value });
        assert.equal(bad.status, 400, field);
        assert.ok(bad.body.errors.some((e: { field: string }) => e.field === field), field);
      }
      assert.deepEqual([a1.roleId, a1.organizationId], ["r1", "o1"]);
    });

    it("owner: email and password only (name → 400, edited with PUT /profile)", async () => {
      const r = await req("PUT", "/account", OWNER1(), { email: "boss@x.com", password: "boss-pass", currentPassword: "owner-pass" });
      assert.equal(r.status, 200);
      assert.equal(orgs.get("o1")!.email, "boss@x.com");
      assert.ok(await bcrypt.compare("boss-pass", orgs.get("o1")!.password));
      assert.ok(!/password|boss-pass/i.test(r.raw));
      const named = await req("PUT", "/account", OWNER1(), { name: "X" });
      assert.equal(named.status, 400);
      assert.ok(named.body.errors.some((e: { field: string }) => e.field === "name"));
    });

    it("email is unique across organizations AND admins (any organization, super admins too) → 409; keeping its own email is fine", async () => {
      for (const email of ["owner2@x.com", "a2@x.com", "a1b@x.com", "super@x.com"]) {
        assert.equal((await req("PUT", "/account", ADMIN1(), { email })).status, 409, `admin → ${email}`);
        assert.equal((await req("PUT", "/account", OWNER1(), { email })).status, 409, `owner → ${email}`);
      }
      assert.equal((await req("PUT", "/account", OWNER1(), { email: "a1@x.com" })).status, 409, "owner → its own sub-admin");
      assert.equal((await req("PUT", "/account", ADMIN1(), { email: "owner1@x.com" })).status, 409, "sub-admin → its owner");
      assert.equal((await req("PUT", "/account", ADMIN1(), { email: "a1@x.com" })).status, 200);
      assert.equal((await req("PUT", "/account", OWNER1(), { email: "owner1@x.com" })).status, 200);
      assert.equal(admins.get("a1")!.email, "a1@x.com");
    });

    it("password: currentPassword missing → 400, wrong → generic 400, < 6 chars → 400", async () => {
      const missing = await req("PUT", "/account", ADMIN1(), { password: "newpass1" });
      assert.equal(missing.status, 400);
      assert.ok(missing.body.errors.some((e: { field: string }) => e.field === "currentPassword"));
      const wrong = await req("PUT", "/account", ADMIN1(), { password: "newpass1", currentPassword: "owner-pass" });
      assert.equal(wrong.status, 400);
      assert.equal(wrong.body.message, "Current password is incorrect");
      assert.equal((await req("PUT", "/account", ADMIN1(), { password: "123", currentPassword: "admin-pass" })).status, 400);
      assert.equal(admins.get("a1")!.password, HASH_ADMIN);
    });

    it("the current token stays valid after a password change (provisional)", async () => {
      const tok = ADMIN1();
      assert.equal((await req("PUT", "/account", tok, { password: "newpass1", currentPassword: "admin-pass" })).status, 200);
      assert.equal((await req("GET", "/account", tok)).status, 200);
    });

    it("isolation: a token of organization 2 never reads or writes organization 1", async () => {
      const r = await req("PUT", "/account", ADMIN2(), { name: "Org2 admin" });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.id, "a2");
      assert.equal(admins.get("a1")!.name, "Admin One");
      // a forged token pairing an admin with another organization is rejected by authentication
      assert.equal((await req("GET", "/account", sign("a1", "o2"))).status, 401);
    });
  });
});
