import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { decryptSecret } from "../../../src/core/utils/secret-box";
import { env } from "../../../src/config/env";
import {
  createPaymentMethodSchema,
  isValidRedirectionUrl,
  paymentMethodListQuerySchema,
  updatePaymentMethodSchema,
} from "../../../src/modules/payment-methods/payment-methods.schema";
import { paymentMethodsService } from "../../../src/modules/payment-methods/payment-methods.service";
import { prisma } from "../../../src/prisma/client";
import { FakeMoneyDb } from "../../helpers/fake-money-db";
import { integrationMethodRow, manualMethodRow } from "../../helpers/payment-fixtures";

const statusOf = (err: unknown) => (err instanceof AppError ? err.statusCode : undefined);
const fields = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[] }> } }) =>
  r.success ? [] : r.error!.issues.map((i) => i.path.join(".") || "(root)");

const SECRET = "sk_test_SUPER_SECRET_123";
const HMAC = "HMAC_SUPER_SECRET_456";

const manualBody = { name: "Bank transfer", nameAr: "تحويل بنكي", type: "manual" as const, isActive: true, logo: null };
const integrationBody = {
  name: "Card gateway",
  nameAr: "بوابة البطاقات",
  type: "integration" as const,
  isActive: true,
  isDefault: true,
  environment: "test" as const,
  logo: null,
  secretKey: SECRET,
  publicKey: "pk_test_example",
  integrationId: "5966344",
  hmac: HMAC,
  callbackUrl: "https://api.kidsero.com/api/payments/callback",
};
const PNG = { fileName: "l.png", mimeType: "image/png", base64: "iVBORw0KGgo=" };

function assertNoSecrets(value: unknown) {
  const text = JSON.stringify(value);
  for (const s of [SECRET, HMAC, "secretKey", "hmacEncrypted", "secretKeyEncrypted", '"hmac"']) assert.ok(!text.includes(s), `leaked ${s}`);
}

describe("Payment methods (contract v1.4 §11)", () => {
  let db: FakeMoneyDb;
  let saved: string[];
  let deleted: string[];

  before(() => {
    Object.assign(fileStorage, {
      save: async (folder: string) => {
        const p = `${folder}/logo-${saved.length + 1}.png`;
        saved.push(p);
        return p;
      },
      delete: async (p: string | null | undefined) => {
        if (p) deleted.push(p);
      },
    });
  });
  after(() => {
    delete (fileStorage as unknown as Record<string, unknown>).save;
    delete (fileStorage as unknown as Record<string, unknown>).delete;
  });
  beforeEach(() => {
    db = new FakeMoneyDb().install();
    saved = [];
    deleted = [];
  });
  afterEach(() => db.restore());

  describe("validation (§11.1–11.3)", () => {
    it("manual: name, nameAr, type, isActive required; logo optional; every gateway key → 400 on that field", () => {
      assert.ok(createPaymentMethodSchema.safeParse(manualBody).success);
      assert.ok(createPaymentMethodSchema.safeParse({ ...manualBody, logo: PNG }).success);
      for (const k of ["name", "nameAr", "isActive"]) {
        const body: Record<string, unknown> = { ...manualBody };
        delete body[k];
        assert.deepEqual(fields(createPaymentMethodSchema.safeParse(body)), [k]);
      }
      for (const k of ["secretKey", "publicKey", "integrationId", "hmac", "callbackUrl", "environment", "isDefault"]) {
        const value = k === "isDefault" ? false : k === "environment" ? "test" : "x";
        assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...manualBody, [k]: value })), [k], k);
      }
      assert.equal(createPaymentMethodSchema.safeParse({ ...manualBody, extra: 1 }).success, false);
    });

    it("integration: every gateway field required; environment test|live; callbackUrl absolute http(s)", () => {
      assert.ok(createPaymentMethodSchema.safeParse(integrationBody).success);
      for (const k of ["environment", "isActive", "isDefault", "secretKey", "publicKey", "integrationId", "hmac", "callbackUrl"]) {
        const body: Record<string, unknown> = { ...integrationBody };
        delete body[k];
        assert.deepEqual(fields(createPaymentMethodSchema.safeParse(body)), [k], k);
      }
      assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...integrationBody, environment: "TEST" })), ["environment"]);
      for (const url of ["/api/payments/callback", "ftp://x.com/cb", "not a url", "javascript:alert(1)"]) {
        assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...integrationBody, callbackUrl: url })), ["callbackUrl"], url);
      }
      assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...integrationBody, secretKey: "" })), ["secretKey"]);
      assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...integrationBody, type: "cash" })), ["type"]);
    });

    it("list query: type and isActive filters", () => {
      assert.deepEqual(paymentMethodListQuerySchema.parse({ isActive: "false", type: "manual" }), { isActive: false, type: "manual" });
      assert.equal(paymentMethodListQuerySchema.safeParse({ isActive: "yes" }).success, false);
      assert.equal(updatePaymentMethodSchema.safeParse({ foo: 1 }).success, false);
    });
  });

  describe("CRUD", () => {
    it("integration: secrets encrypted at rest, never returned (hasSecretKey/hasHmac); manual has no gateway fields and isDefault false", async () => {
      const created = await paymentMethodsService.create(integrationBody);
      assertNoSecrets(created);
      assert.deepEqual([created.hasSecretKey, created.hasHmac, created.isDefault, created.environment], [true, true, true, "test"]);
      const row = db.paymentMethods.get(created.id)!;
      assert.ok(!String(row.secretKeyEncrypted).includes(SECRET));
      assert.ok(!String(row.hmacEncrypted).includes(HMAC));
      assert.equal(decryptSecret(row.secretKeyEncrypted as string), SECRET);
      assert.equal(decryptSecret(row.hmacEncrypted as string), HMAC);
      assertNoSecrets(await paymentMethodsService.getById(created.id));
      assertNoSecrets(await paymentMethodsService.list({}));

      const m = await paymentMethodsService.create(manualBody);
      assert.deepEqual(
        [m.isDefault, m.hasSecretKey, m.hasHmac, m.environment, m.publicKey, m.integrationId, m.callbackUrl],
        [false, false, false, null, null, null, null]
      );
    });

    it("PUT keeps the stored secrets when omitted or empty; a new value replaces them", async () => {
      const { id } = await paymentMethodsService.create(integrationBody);
      const before = { ...db.paymentMethods.get(id)! };
      const r = await paymentMethodsService.update(id, { name: "Renamed", secretKey: "", hmac: "" });
      assertNoSecrets(r);
      assert.equal(r.name, "Renamed");
      assert.equal(db.paymentMethods.get(id)!.secretKeyEncrypted, before.secretKeyEncrypted);
      assert.equal(db.paymentMethods.get(id)!.hmacEncrypted, before.hmacEncrypted);
      await paymentMethodsService.update(id, { secretKey: "sk_new" });
      assert.equal(decryptSecret(db.paymentMethods.get(id)!.secretKeyEncrypted as string), "sk_new");
      assert.equal(decryptSecret(db.paymentMethods.get(id)!.hmacEncrypted as string), HMAC);
    });

    it("PUT: type cannot change (400); gateway keys on a manual method → 400 on each field", async () => {
      const m = await paymentMethodsService.create(manualBody);
      await assert.rejects(paymentMethodsService.update(m.id, { type: "integration" }), (e: AppError) => e.statusCode === 400 && e.errors[0]!.field === "type");
      await assert.rejects(
        paymentMethodsService.update(m.id, { isDefault: true, publicKey: "pk" }),
        (e: AppError) => e.statusCode === 400 && e.errors.map((x) => x.field).sort().join() === "isDefault,publicKey"
      );
      const i = await paymentMethodsService.create(integrationBody);
      await assert.rejects(paymentMethodsService.update(i.id, { type: "manual" }), (e: AppError) => e.statusCode === 400);
      assert.equal((await paymentMethodsService.update(i.id, { type: "integration", isActive: false })).isActive, false);
      await assert.rejects(paymentMethodsService.update("missing", { name: "x" }), (e: AppError) => e.statusCode === 404);
    });

    it("logo (§0.6): omitted/null keeps it, a FileUpload replaces it and the old file is deleted", async () => {
      const m = await paymentMethodsService.create({ ...manualBody, logo: PNG });
      assert.match(String(m.logo), /payment-methods\/logo-1\.png$/);
      await paymentMethodsService.update(m.id, { name: "A" });
      await paymentMethodsService.update(m.id, { logo: null });
      assert.equal(db.paymentMethods.get(m.id)!.logo, "payment-methods/logo-1.png");
      await paymentMethodsService.update(m.id, { logo: PNG });
      assert.equal(db.paymentMethods.get(m.id)!.logo, "payment-methods/logo-2.png");
      assert.deepEqual(deleted, ["payment-methods/logo-1.png"]);
      await paymentMethodsService.remove(m.id);
      assert.deepEqual(deleted, ["payment-methods/logo-1.png", "payment-methods/logo-2.png"]);
    });

    it("only one default: saving isDefault=true clears it on every other method", async () => {
      const a = await paymentMethodsService.create(integrationBody);
      const b = await paymentMethodsService.create({ ...integrationBody, name: "B" });
      assert.deepEqual([db.paymentMethods.get(a.id)!.isDefault, db.paymentMethods.get(b.id)!.isDefault], [false, true]);
      await paymentMethodsService.update(a.id, { isDefault: true });
      assert.deepEqual([db.paymentMethods.get(a.id)!.isDefault, db.paymentMethods.get(b.id)!.isDefault], [true, false]);
      await paymentMethodsService.update(a.id, { isDefault: false });
      assert.equal([...db.paymentMethods.values()].filter((m) => m.isDefault).length, 0);
    });

    it("concurrency: simultaneous saves never leave two defaults (the loser retries after the unique index rejects it)", async () => {
      const ids = [];
      for (let i = 0; i < 4; i++) ids.push((await paymentMethodsService.create({ ...integrationBody, name: `G${i}`, isDefault: false })).id);
      // Count transactions: more transactions than saves proves that races were lost and retried.
      const tx = (prisma as unknown as { $transaction: (...a: unknown[]) => Promise<unknown> }).$transaction;
      let txCount = 0;
      Object.defineProperty(prisma, "$transaction", { configurable: true, value: (...a: unknown[]) => (txCount++, tx(...a)) });
      for (let round = 0; round < 5; round++) {
        await Promise.all([
          ...ids.map((id) => paymentMethodsService.update(id, { isDefault: true })),
          paymentMethodsService.create({ ...integrationBody, name: `New${round}` }),
        ]);
        const defaults = [...db.paymentMethods.values()].filter((m) => m.isDefault === true || m.defaultSlot === true);
        assert.equal(defaults.length, 1, `round ${round}`);
        assert.equal(defaults[0]!.isDefault, true);
        assert.equal(defaults[0]!.defaultSlot, true);
      }
      assert.ok(txCount > 5 * 5, `expected lost races to be retried (transactions: ${txCount})`);
    });

    it("DELETE: 409 while a payment in pending or processing uses it; allowed when only finished payments do", async () => {
      const m = await paymentMethodsService.create(manualBody);
      for (const status of ["pending", "processing"]) {
        db.payments.set("p", { id: "p", parentId: "par-1", purpose: "subscription", status, amount: new Prisma.Decimal(1), paymentMethodId: m.id, createdAt: new Date() });
        await assert.rejects(paymentMethodsService.remove(m.id), (e: unknown) => statusOf(e) === 409, status);
      }
      db.payments.set("p", { ...db.payments.get("p")!, status: "approved" });
      assert.deepEqual(await paymentMethodsService.remove(m.id), {});
      assert.equal(db.paymentMethods.size, 0);
      await assert.rejects(paymentMethodsService.remove(m.id), (e: unknown) => statusOf(e) === 404);
    });

    it("list: paginated, filters type and isActive", async () => {
      await paymentMethodsService.create(manualBody);
      await paymentMethodsService.create({ ...manualBody, name: "Cash", isActive: false });
      await paymentMethodsService.create(integrationBody);
      const all = await paymentMethodsService.list({ page: 1, limit: 2 });
      assert.equal(all.items.length, 2);
      assert.equal(all.pagination.total, 3);
      assert.equal((await paymentMethodsService.list({ type: "integration" })).items.length, 1);
      assert.deepEqual((await paymentMethodsService.list({ isActive: false })).items.map((m) => m.name), ["Cash"]);
    });
  });

  describe("extension fields: apiKey (write-only) and redirectionUrl", () => {
    const API_KEY = "ZXlKMGVYQWlPaUpLVjFRaUxDSmhiR2NpT2lKSVV6VXhNaUo5_API_SECRET";

    it("apiKey is encrypted at rest, never returned (hasApiKey), kept on PUT without it or with \"\", replaced by a new value", async () => {
      const created = await paymentMethodsService.create({ ...integrationBody, apiKey: API_KEY, redirectionUrl: "https://app.kidsero.com/paid" });
      assert.equal(created.hasApiKey, true);
      assert.equal(created.redirectionUrl, "https://app.kidsero.com/paid");
      const row = db.paymentMethods.get(created.id)!;
      assert.ok(!String(row.apiKeyEncrypted).includes(API_KEY));
      assert.equal(decryptSecret(row.apiKeyEncrypted as string), API_KEY);
      for (const out of [created, await paymentMethodsService.getById(created.id), await paymentMethodsService.list({})]) {
        const text = JSON.stringify(out);
        assert.ok(!text.includes(API_KEY) && !text.includes("apiKeyEncrypted") && !text.includes('"apiKey"'));
      }
      const before = row.apiKeyEncrypted;
      await paymentMethodsService.update(created.id, { name: "X" });
      await paymentMethodsService.update(created.id, { apiKey: "" });
      assert.equal(db.paymentMethods.get(created.id)!.apiKeyEncrypted, before);
      await paymentMethodsService.update(created.id, { apiKey: "new-key" });
      assert.equal(decryptSecret(db.paymentMethods.get(created.id)!.apiKeyEncrypted as string), "new-key");
      const cleared = await paymentMethodsService.update(created.id, { redirectionUrl: null });
      assert.equal(cleared.redirectionUrl, null);
    });

    it("both are optional on an integration method (hasApiKey false); the parent list never shows them", async () => {
      const m = await paymentMethodsService.create(integrationBody);
      assert.deepEqual([m.hasApiKey, m.redirectionUrl], [false, null]);
      const text = JSON.stringify(await paymentMethodsService.listForParents());
      assert.ok(!text.includes("redirectionUrl") && !text.includes("hasApiKey"));
    });

    it("manual methods reject both keys with 400 on that field (create and PUT)", async () => {
      assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...manualBody, apiKey: "k" })), ["apiKey"]);
      assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...manualBody, redirectionUrl: "https://a.b/c" })), ["redirectionUrl"]);
      const m = await paymentMethodsService.create(manualBody);
      await assert.rejects(
        paymentMethodsService.update(m.id, { apiKey: "k", redirectionUrl: "https://a.b/c" }),
        (e: AppError) => e.statusCode === 400 && e.errors.map((x) => x.field).sort().join() === "apiKey,redirectionUrl"
      );
    });

    it("redirectionUrl: absolute only; https required in production", () => {
      for (const url of ["/paid", "paid", "ftp://a.b/c", "not a url"]) {
        assert.deepEqual(fields(createPaymentMethodSchema.safeParse({ ...integrationBody, redirectionUrl: url })), ["redirectionUrl"], url);
      }
      assert.ok(createPaymentMethodSchema.safeParse({ ...integrationBody, redirectionUrl: "http://localhost:3000/paid" }).success);
      assert.equal(isValidRedirectionUrl("http://app.kidsero.com/paid", "production"), false);
      assert.equal(isValidRedirectionUrl("https://app.kidsero.com/paid", "production"), true);
      const saved = env.NODE_ENV;
      (env as { NODE_ENV: string }).NODE_ENV = "production";
      try {
        assert.deepEqual(fields(updatePaymentMethodSchema.safeParse({ redirectionUrl: "http://app.kidsero.com/paid" })), ["redirectionUrl"]);
        assert.ok(updatePaymentMethodSchema.safeParse({ redirectionUrl: "https://app.kidsero.com/paid" }).success);
      } finally {
        (env as { NODE_ENV: string }).NODE_ENV = saved;
      }
    });
  });

  describe("parents and the wallet gateway", () => {
    it("GET /api/parents/payment-methods: active only, manual and integration shapes, never secrets, callbackUrl or has* flags", async () => {
      db.paymentMethods.set("pm-manual", manualMethodRow());
      db.paymentMethods.set("pm-off", manualMethodRow("pm-off", { isActive: false }));
      db.paymentMethods.set("pm-card", integrationMethodRow("pm-card", { secretKey: SECRET, hmac: HMAC }));
      const list = await paymentMethodsService.listForParents();
      assert.deepEqual(list.map((m) => m.id), ["pm-card", "pm-manual"]);
      assert.deepEqual(Object.keys(list[1]!).sort(), ["id", "logo", "name", "nameAr", "type"]);
      assert.deepEqual(Object.keys(list[0]!).sort(), ["environment", "id", "integrationId", "isDefault", "logo", "name", "nameAr", "publicKey", "type"]);
      const text = JSON.stringify(list);
      for (const s of [SECRET, HMAC, "callbackUrl", "hasSecretKey", "hasHmac", "callback"]) assert.ok(!text.includes(s), s);
    });

    it("wallet gateway: the default active integration; else the only active one; else 409", async () => {
      await assert.rejects(paymentMethodsService.walletGateway(), (e: AppError) => e.statusCode === 409 && /No payment gateway is configured/.test(e.message));
      db.paymentMethods.set("g1", integrationMethodRow("g1", { isDefault: false, defaultSlot: null }));
      assert.equal((await paymentMethodsService.walletGateway()).id, "g1");
      db.paymentMethods.set("g2", integrationMethodRow("g2", { isDefault: false, defaultSlot: null }));
      await assert.rejects(paymentMethodsService.walletGateway(), (e: unknown) => statusOf(e) === 409);
      db.paymentMethods.set("g2", integrationMethodRow("g2", { isDefault: true, defaultSlot: true }));
      assert.equal((await paymentMethodsService.walletGateway()).id, "g2");
      db.paymentMethods.set("g2", integrationMethodRow("g2", { isDefault: true, defaultSlot: true, isActive: false }));
      assert.equal((await paymentMethodsService.walletGateway()).id, "g1", "an inactive default is skipped");
    });
  });
});
