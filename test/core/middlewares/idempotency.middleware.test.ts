import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../src/prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import {
  _resetIdempotencyInFlight,
  canonicalJson,
  cleanupExpiredIdempotencyKeys,
  idempotent,
  runIdempotent,
} from "../../../src/core/middlewares/idempotency.middleware";

type KeyRow = {
  id: string;
  scope: string;
  key: string;
  endpoint: string;
  requestHash: string;
  responseStatus: number | null;
  responseBody: unknown;
  expiresAt: Date;
};

/** Fake idempotency_keys table with staged (transactional) writes. */
class FakeKeys {
  rows = new Map<string, KeyRow>();
  private seq = 0;
  private originals: Record<string, unknown> = {};

  private id(scope: string, key: string) {
    return `${scope}|${key}`;
  }

  model(stage: Array<() => void> | null) {
    const staged = new Map<string, KeyRow>();
    const get = (k: string) => staged.get(k) ?? this.rows.get(k);
    const apply = (fn: () => void) => (stage ? stage.push(fn) : fn());
    return {
      findUnique: async ({ where }: { where: { scope_key: { scope: string; key: string } } }) =>
        get(this.id(where.scope_key.scope, where.scope_key.key)) ?? null,
      create: async ({ data }: { data: Omit<KeyRow, "id" | "responseStatus" | "responseBody"> }) => {
        const k = this.id(data.scope, data.key);
        if (get(k)) {
          throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: Prisma.prismaVersion.client });
        }
        const row: KeyRow = { id: `k${++this.seq}`, responseStatus: null, responseBody: null, ...data };
        staged.set(k, row);
        apply(() => this.rows.set(k, row));
        return row;
      },
      update: async ({ where, data }: { where: { scope_key: { scope: string; key: string } }; data: Partial<KeyRow> }) => {
        const k = this.id(where.scope_key.scope, where.scope_key.key);
        const next = { ...get(k)!, ...data };
        staged.set(k, next);
        apply(() => this.rows.set(k, next));
        return next;
      },
      deleteMany: async ({ where }: { where: { id?: string; expiresAt: { lt?: Date; lte?: Date } } }) => {
        let count = 0;
        for (const [k, r] of this.rows) {
          const lim = where.expiresAt.lt ?? where.expiresAt.lte!;
          if ((where.id === undefined || r.id === where.id) && r.expiresAt.getTime() <= lim.getTime()) {
            this.rows.delete(k);
            count++;
          }
        }
        return { count };
      },
    };
  }

  install() {
    this.originals.idempotencyKey = (prisma as unknown as Record<string, unknown>).idempotencyKey;
    Object.defineProperty(prisma, "idempotencyKey", { value: this.model(null), configurable: true });
    return this;
  }

  restore() {
    Object.defineProperty(prisma, "idempotencyKey", { value: this.originals.idempotencyKey, configurable: true });
  }

  /** A business transaction against this table: commit on success, rollback on throw. */
  async transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const stage: Array<() => void> = [];
    const tx = { idempotencyKey: this.model(stage) } as unknown as Prisma.TransactionClient;
    const out = await fn(tx);
    for (const w of stage) w();
    return out;
  }
}

class FakeRes extends EventEmitter {
  statusCode = 200;
  headers: Record<string, string> = {};
  body: unknown;
  setHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  status(c: number) {
    this.statusCode = c;
    return this;
  }
  json(b: unknown) {
    this.body = b;
    this.emit("finish");
    return this;
  }
}

function makeReq(key: string | undefined, body: unknown, url = "/api/financial/pay"): Request {
  return {
    method: "POST",
    originalUrl: url,
    body,
    user: { id: "fd1", panel: "financial" },
    header: (name: string) => (name.toLowerCase() === "idempotency-key" ? key : undefined),
  } as unknown as Request;
}

/** Runs the middleware and, if it passes, the "business" handler in a transaction. */
async function call(
  keys: FakeKeys,
  key: string | undefined,
  body: unknown,
  opts: { required?: boolean; handler?: (tx: Prisma.TransactionClient) => Promise<unknown>; hold?: Promise<void> } = {}
) {
  const req = makeReq(key, body);
  const res = new FakeRes();
  let error: unknown;
  let passed = false;
  await idempotent({ required: opts.required ?? true })(req, res as unknown as Response, ((err?: unknown) => {
    if (err) error = err;
    else passed = true;
  }) as NextFunction);
  if (error) return { status: (error as AppError).statusCode, error, res };
  if (!passed) return { status: res.statusCode, res, replay: res.headers["Idempotent-Replay"] === "true" };

  try {
    const data = await keys.transaction(async (tx) =>
      runIdempotent(tx, req.idempotency, 201, async () => {
        if (opts.hold) await opts.hold;
        return opts.handler ? opts.handler(tx) : { id: "pu1", total: 20 };
      })
    );
    res.status(201).json({ message: "success", data });
  } catch (err) {
    res.emit("finish");
    return { status: err instanceof AppError ? err.statusCode : 500, error: err, res };
  }
  return { status: res.statusCode, res, replay: false };
}

describe("Idempotency keys (provisional decision 6)", () => {
  let keys: FakeKeys;
  beforeEach(() => {
    keys = new FakeKeys().install();
    _resetIdempotencyInFlight();
  });
  afterEach(() => keys.restore());

  it("required: missing or malformed key → 400", async () => {
    assert.equal((await call(keys, undefined, {})).status, 400);
    assert.equal((await call(keys, "short", {})).status, 400);
    assert.equal((await call(keys, "has space in it", {})).status, 400);
    assert.equal((await call(keys, "x".repeat(129), {})).status, 400);
  });

  it("optional: no key → runs normally and stores nothing", async () => {
    const r = await call(keys, undefined, { a: 1 }, { required: false });
    assert.equal(r.status, 201);
    assert.equal(keys.rows.size, 0);
  });

  it("same key + same body → stored response replayed (same status and body) with Idempotent-Replay, without executing again", async () => {
    let runs = 0;
    const handler = async () => ({ id: `pu${++runs}` });
    const first = await call(keys, "key-00000001", { b: 2, a: 1 }, { handler });
    assert.equal(first.status, 201);
    const second = await call(keys, "key-00000001", { a: 1, b: 2 }, { handler }); // key order does not matter
    assert.equal(second.status, 201);
    assert.equal(second.replay, true);
    assert.deepEqual(second.res.body, { message: "success", data: { id: "pu1" } });
    assert.equal(runs, 1);
  });

  it("same key + different body → 422", async () => {
    await call(keys, "key-00000002", { amount: 10 });
    assert.equal((await call(keys, "key-00000002", { amount: 11 })).status, 422);
  });

  it("same key still in flight → 409", async () => {
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const first = call(keys, "key-00000003", { x: 1 }, { hold });
    await new Promise((r) => setImmediate(r));
    const second = await call(keys, "key-00000003", { x: 1 });
    assert.equal(second.status, 409);
    release();
    assert.equal((await first).status, 201);
    // After it finished, the same request is a replay.
    assert.equal((await call(keys, "key-00000003", { x: 1 })).replay, true);
  });

  it("a rolled-back request leaves no key, and a retry executes again", async () => {
    const failing = await call(keys, "key-00000004", { y: 1 }, {
      handler: async () => {
        throw new AppError(400, "Insufficient balance");
      },
    });
    assert.equal(failing.status, 400);
    assert.equal(keys.rows.size, 0);
    const retry = await call(keys, "key-00000004", { y: 1 });
    assert.equal(retry.status, 201);
    assert.equal(keys.rows.size, 1);
  });

  it("keys are scoped per panel and actor", async () => {
    await call(keys, "key-00000005", { z: 1 });
    const [row] = [...keys.rows.values()];
    assert.equal(row!.scope, "financial:fd1");
    assert.equal(row!.endpoint, "POST /api/financial/pay");
    assert.ok(row!.expiresAt.getTime() > Date.now() + 23 * 3600 * 1000);
  });

  it("expired keys are ignored and removed by the cleanup", async () => {
    await call(keys, "key-00000006", { z: 1 });
    for (const r of keys.rows.values()) r.expiresAt = new Date(Date.now() - 1000);
    const again = await call(keys, "key-00000006", { z: 2 }); // would be 422 if not expired
    assert.equal(again.status, 201);
    for (const r of keys.rows.values()) r.expiresAt = new Date(Date.now() - 1000);
    assert.equal(await cleanupExpiredIdempotencyKeys(), 1);
    assert.equal(keys.rows.size, 0);
  });

  it("canonicalJson sorts keys and drops undefined", () => {
    assert.equal(canonicalJson({ b: 1, a: [{ d: 1, c: undefined }] }), '{"a":[{"d":1}],"b":1}');
  });
});
