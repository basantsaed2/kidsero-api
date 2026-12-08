import { createHash } from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { AppError, BadRequestError, ConflictError, UnauthorizedError } from "../errors/app-error";

/**
 * Idempotency keys (provisional decision 6, used by the money endpoints).
 *
 * - Header `Idempotency-Key`: 8 to 128 safe characters [A-Za-z0-9_.:-].
 * - Scope: "<panel>:<actor id>". Keys expire after 24 hours.
 * - Same key + same request → the stored response (same status and body) with
 *   the header `Idempotent-Replay: true`, without executing again.
 * - Same key + different request → 422.
 * - Same key still in flight → 409.
 * - The key row is inserted INSIDE the business transaction (begin) and the
 *   response is stored in that same transaction (finish), so a rolled-back
 *   request leaves no key and can be retried.
 *
 * In-flight detection is process-local (single instance, decision 8). Across
 * instances the unique (scope, key) index still prevents a double execution:
 * the second insert waits for the first transaction and then fails → 409, and
 * a retry replays the stored response.
 */

export const IDEMPOTENCY_HEADER = "Idempotency-Key";
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export interface IdempotencyHandle {
  scope: string;
  key: string;
  endpoint: string;
  requestHash: string;
  /** Insert the key row inside the business transaction. */
  begin(tx: Prisma.TransactionClient): Promise<void>;
  /** Store the response inside the same transaction. */
  finish(tx: Prisma.TransactionClient, status: number, body: unknown): Promise<void>;
}

declare global {
  namespace Express {
    interface Request {
      idempotency?: IdempotencyHandle;
    }
  }
}

/** Stable JSON: object keys sorted, so key order in the body does not change the hash. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function hashRequest(endpoint: string, body: unknown): string {
  return createHash("sha256").update(canonicalJson({ endpoint, body: body ?? null }), "utf8").digest("hex");
}

const inFlight = new Set<string>();

/** Tests only. */
export function _resetIdempotencyInFlight(): void {
  inFlight.clear();
}

function makeHandle(scope: string, key: string, endpoint: string, requestHash: string): IdempotencyHandle {
  return {
    scope,
    key,
    endpoint,
    requestHash,
    async begin(tx) {
      try {
        await tx.idempotencyKey.create({
          data: { scope, key, endpoint, requestHash, expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw new ConflictError("A request with this Idempotency-Key is already in progress");
        }
        throw err;
      }
    },
    async finish(tx, status, body) {
      await tx.idempotencyKey.update({
        where: { scope_key: { scope, key } },
        data: { responseStatus: status, responseBody: JSON.parse(JSON.stringify(body)) as Prisma.InputJsonValue },
      });
    },
  };
}

/**
 * Runs `fn` inside the caller's transaction with the idempotency key (if any):
 * begin → fn → store { message: "success", data } with `status`.
 */
export async function runIdempotent<T>(
  tx: Prisma.TransactionClient,
  handle: IdempotencyHandle | undefined,
  status: number,
  fn: () => Promise<T>
): Promise<T> {
  if (handle) await handle.begin(tx);
  const data = await fn();
  if (handle) await handle.finish(tx, status, { message: "success", data });
  return data;
}

export function idempotent(opts: { required: boolean }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError("Authentication required");

      const raw = req.header(IDEMPOTENCY_HEADER);
      if (raw === undefined || raw === "") {
        if (opts.required) {
          throw new BadRequestError("Idempotency-Key header is required", [
            { field: IDEMPOTENCY_HEADER, message: "Idempotency-Key header is required" },
          ]);
        }
        return next();
      }
      if (!KEY_PATTERN.test(raw)) {
        throw new BadRequestError("Invalid Idempotency-Key", [
          { field: IDEMPOTENCY_HEADER, message: "Must be 8 to 128 characters: letters, digits, _ . : -" },
        ]);
      }

      const scope = `${req.user.panel}:${req.user.id}`;
      const endpoint = `${req.method} ${(req.originalUrl.split("?")[0] ?? "").replace(/\/+$/, "")}`;
      const requestHash = hashRequest(endpoint, req.body);

      let existing = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key: raw } } });
      if (existing && existing.expiresAt.getTime() <= Date.now()) {
        await prisma.idempotencyKey.deleteMany({ where: { id: existing.id, expiresAt: { lte: new Date() } } });
        existing = null;
      }

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(422, "Idempotency-Key was already used with a different request");
        }
        if (existing.responseStatus === null || existing.responseBody === null) {
          throw new ConflictError("A request with this Idempotency-Key is already in progress");
        }
        res.setHeader("Idempotent-Replay", "true");
        res.status(existing.responseStatus).json(existing.responseBody);
        return;
      }

      const flightKey = `${scope}\n${raw}`;
      if (inFlight.has(flightKey)) {
        throw new ConflictError("A request with this Idempotency-Key is already in progress");
      }
      inFlight.add(flightKey);
      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          inFlight.delete(flightKey);
        }
      };
      res.on("finish", release);
      res.on("close", release);

      req.idempotency = makeHandle(scope, raw, endpoint, requestHash);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Daily cleanup: delete expired keys. */
export async function cleanupExpiredIdempotencyKeys(): Promise<number> {
  const res = await prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return res.count;
}
