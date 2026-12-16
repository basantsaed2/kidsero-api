/**
 * Parent push dispatcher (extension, not in contract v2).
 *
 * Outbox design: parent_push_deliveries rows are created (status pending) in
 * the same transaction as the parent notification. This dispatcher sends them
 * AFTER the commit, both when kicked right after a check-in (fire-and-forget)
 * and from an interval worker. A push failure never fails, delays or rolls
 * back a check-in: every public entry point catches everything.
 *
 * Claiming: a row is claimed with a conditional update
 *   (status pending|failed AND nextAttemptAt <= now) → sending
 * one row at a time, so two concurrent runs (or two servers) never send the
 * same row twice. While `sending`, nextAttemptAt holds the lease end
 * (claim time + 2 minutes); a row still `sending` after its lease is requeued.
 * Outcomes are written only while the row still holds THIS run's lease
 * (status sending AND nextAttemptAt = leaseEnd), so a run that outlived its
 * lease can never overwrite the outcome of the run that re-claimed the row.
 *
 * Terminal states: sent, skipped, and failed with nextAttemptAt = NEVER
 * (9999-12-31). A retryable failure is `failed` with a future nextAttemptAt.
 */
import { Prisma } from "@prisma/client";
import type { Message } from "firebase-admin/messaging";
import { env } from "../../config/env";
import { prisma } from "../../prisma/client";
import {
  createFirebaseMessagingClient,
  loadFirebaseCredentials,
  maskToken,
  PushMessagingClient,
  PushSendResult,
} from "./fcm-client";
import { buildPushMessage } from "./push-payload";

export const FCM_BATCH_SIZE = 500;
export const SENDING_LEASE_MS = 2 * 60 * 1000;
export const BACKOFF_BASE_MS = 30 * 1000;
export const BACKOFF_MAX_MS = 60 * 60 * 1000;
export const DELIVERY_RETENTION_DAYS = 30;
/** nextAttemptAt of a permanently failed delivery. */
export const NEVER = new Date("9999-12-31T00:00:00.000Z");

/** Errors that mean the token is dead: delete the device, never retry. */
export const PERMANENT_ERROR_CODES = new Set<string>([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
  "messaging/mismatched-credential",
  "messaging/sender-id-mismatch",
  "UNREGISTERED",
  "INVALID_ARGUMENT",
  "SENDER_ID_MISMATCH",
]);

export type PushDb = Pick<
  Prisma.TransactionClient,
  "parentPushDelivery" | "parentDevice" | "tripStudent" | "studentTransferRequest" | "schoolBusRequest" | "payment"
>;

export interface PushLogger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export interface PushDispatcherOptions {
  db: PushDb;
  /** null → push disabled: pending deliveries are marked skipped. */
  client: PushMessagingClient | null;
  dryRun: boolean;
  maxAttempts: number;
  batchSize?: number;
  now?: () => Date;
  logger?: PushLogger;
}

export interface PushRunStats {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
}

export function backoffDelayMs(attempts: number): number {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
}

function shortError(code: string, message: string | undefined, token: string): string {
  const text = `${code}${message ? `: ${message}` : ""}`.split(token).join("[token]");
  return text.slice(0, 250);
}

export class PushDispatcher {
  private readonly db: PushDb;
  private readonly client: PushMessagingClient | null;
  private readonly dryRun: boolean;
  private readonly maxAttempts: number;
  private readonly batchSize: number;
  private readonly now: () => Date;
  private readonly log: PushLogger;
  private inFlight: Promise<void> | null = null;
  private rerunRequested = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(opts: PushDispatcherOptions) {
    this.db = opts.db;
    this.client = opts.client;
    this.dryRun = opts.dryRun;
    this.maxAttempts = opts.maxAttempts;
    this.batchSize = Math.min(opts.batchSize ?? FCM_BATCH_SIZE, FCM_BATCH_SIZE);
    this.now = opts.now ?? (() => new Date());
    this.log = opts.logger ?? console;
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  /** Fire-and-forget: never throws, never awaited by a check-in. */
  kick(): void {
    if (this.inFlight) {
      this.rerunRequested = true;
      return;
    }
    this.inFlight = (async () => {
      try {
        do {
          this.rerunRequested = false;
          await this.runOnce();
        } while (this.rerunRequested);
      } finally {
        this.inFlight = null;
      }
    })().catch(() => undefined);
  }

  /** Starts the interval worker (unref'd so it never keeps the process alive). */
  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.kick(), intervalMs);
    this.timer.unref();
  }

  /** Stops the worker and waits for the in-flight batch (graceful shutdown). */
  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.rerunRequested = false;
    if (this.inFlight) await this.inFlight;
  }

  /** One dispatch pass. Never throws. */
  async runOnce(): Promise<PushRunStats> {
    const stats: PushRunStats = { claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0 };
    try {
      await this.process(stats);
    } catch (err) {
      const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : "unexpected";
      this.log.error(`[push] dispatch pass failed (${code})`);
    }
    return stats;
  }

  private async process(stats: PushRunStats): Promise<void> {
    const now = this.now();

    // 1. Requeue rows whose `sending` lease expired (crash or lost run).
    await this.db.parentPushDelivery.updateMany({
      where: { status: "sending", nextAttemptAt: { lte: now } },
      data: { status: "pending" },
    });

    // 2. Push disabled: do not retry forever.
    if (!this.client) {
      const res = await this.db.parentPushDelivery.updateMany({
        where: { status: "pending" },
        data: { status: "skipped", lastError: "push disabled" },
      });
      stats.skipped += res.count;
      return;
    }

    // 3. Claim up to one batch, one conditional update per row.
    const candidates = await this.db.parentPushDelivery.findMany({
      where: {
        status: { in: ["pending", "failed"] },
        nextAttemptAt: { lte: now },
        attempts: { lt: this.maxAttempts },
      },
      orderBy: { nextAttemptAt: "asc" },
      take: this.batchSize,
      select: { id: true },
    });
    const leaseEnd = new Date(now.getTime() + SENDING_LEASE_MS);
    const claimed: string[] = [];
    for (const c of candidates) {
      const res = await this.db.parentPushDelivery.updateMany({
        where: { id: c.id, status: { in: ["pending", "failed"] }, nextAttemptAt: { lte: now } },
        data: { status: "sending", nextAttemptAt: leaseEnd },
      });
      if (res.count === 1) claimed.push(c.id);
    }
    stats.claimed = claimed.length;
    if (claimed.length === 0) return;

    // 4. Load what the payload needs.
    const rows = await this.db.parentPushDelivery.findMany({
      where: { id: { in: claimed } },
      select: {
        id: true,
        token: true,
        attempts: true,
        notification: {
          select: {
            id: true,
            alertType: true,
            studentId: true,
            runId: true,
            tripId: true,
            pickupPointId: true,
            referenceId: true,
            createdAt: true,
            student: { select: { name: true } },
            pickupPoint: { select: { pickupPointName: true, pickupPointNameAr: true } },
          },
        },
      },
    });
    const devices = await this.db.parentDevice.findMany({
      where: { token: { in: [...new Set(rows.map((r) => r.token))] } },
      select: { token: true, language: true },
    });
    const languageOf = new Map(devices.map((d) => [d.token, d.language]));
    const tripPairs = rows.flatMap((r) =>
      r.notification.tripId && r.notification.studentId
        ? [{ tripId: r.notification.tripId, studentId: r.notification.studentId }]
        : []
    );
    const childStops =
      tripPairs.length > 0
        ? await this.db.tripStudent.findMany({
            where: { OR: tripPairs },
            select: {
              tripId: true,
              studentId: true,
              pickupPoint: { select: { pickupPointName: true, pickupPointNameAr: true } },
            },
          })
        : [];
    const childStopOf = new Map(childStops.map((s) => [`${s.tripId}:${s.studentId}`, s.pickupPoint]));

    // Transfer requests (v1.3 §9.8): the requesting organization's name.
    const transferIds = [
      ...new Set(
        rows.flatMap((r) =>
          r.notification.alertType === "transferRequest" && r.notification.referenceId
            ? [r.notification.referenceId]
            : []
        )
      ),
    ];
    const transfers =
      transferIds.length > 0
        ? await this.db.studentTransferRequest.findMany({
            where: { id: { in: transferIds } },
            select: { id: true, toOrganization: { select: { name: true, nameAr: true } } },
          })
        : [];
    const orgOf = new Map(transfers.map((t) => [t.id, t.toOrganization]));

    // School bus requests: the school's name.
    const schoolBusIds = [
      ...new Set(
        rows.flatMap((r) =>
          r.notification.alertType === "schoolBusRequest" && r.notification.referenceId
            ? [r.notification.referenceId]
            : []
        )
      ),
    ];
    if (schoolBusIds.length > 0) {
      const requests = await this.db.schoolBusRequest.findMany({
        where: { id: { in: schoolBusIds } },
        select: { id: true, trip: { select: { organization: { select: { name: true, nameAr: true } } } } },
      });
      for (const r of requests) orgOf.set(r.id, r.trip.organization);
    }

    // Payment notifications (extension): the paid plan's name from the payment snapshot.
    const paymentIds = [
      ...new Set(
        rows.flatMap((r) =>
          (r.notification.alertType === "paymentApproved" || r.notification.alertType === "paymentRejected") && r.notification.referenceId
            ? [r.notification.referenceId]
            : []
        )
      ),
    ];
    const payments =
      paymentIds.length > 0
        ? await this.db.payment.findMany({
            where: { id: { in: paymentIds } },
            select: { id: true, planName: true, planNameAr: true },
          })
        : [];
    const planOf = new Map(payments.map((p) => [p.id, p]));

    const messages: Message[] = rows.map((r) => {
      const n = r.notification;
      const childStop =
        (n.tripId ? childStopOf.get(`${n.tripId}:${n.studentId}`) : null) ?? n.pickupPoint;
      const org = n.referenceId ? orgOf.get(n.referenceId) : undefined;
      const plan = n.referenceId ? planOf.get(n.referenceId) : undefined;
      return buildPushMessage({
        token: r.token,
        language: languageOf.get(r.token),
        notificationId: n.id,
        alertType: n.alertType,
        studentId: n.studentId,
        studentName: n.student?.name ?? null,
        tripId: n.runId,
        pickupPointId: n.pickupPointId,
        referenceId: n.referenceId,
        createdAt: n.createdAt,
        childStopName: childStop?.pickupPointName ?? null,
        childStopNameAr: childStop?.pickupPointNameAr ?? null,
        organizationName: org?.name ?? null,
        organizationNameAr: org?.nameAr ?? null,
        planName: plan?.planName ?? null,
        planNameAr: plan?.planNameAr ?? null,
      });
    });

    // 5. Send. A thrown error (network, auth) counts as transient for every row.
    let results: PushSendResult[];
    try {
      results = await this.client.sendEach(messages, this.dryRun);
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err && typeof err.code === "string"
          ? err.code
          : "network-error";
      results = rows.map(() => ({ success: false, errorCode: code, errorMessage: "send failed" }));
    }

    // 6. Record outcomes (still conditional on `sending`).
    const doneAt = this.now();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const result = results[i] ?? { success: false, errorCode: "missing-result" };
      // Fenced by this run's lease: if the lease expired and another run (or
      // server) re-claimed the row, its nextAttemptAt is a newer lease end and
      // this late outcome changes nothing.
      const where = { id: row.id, status: "sending" as const, nextAttemptAt: leaseEnd };

      if (result.success) {
        if (this.dryRun) {
          await this.db.parentPushDelivery.updateMany({
            where,
            data: { status: "skipped", lastError: "dry run (validateOnly)" },
          });
          stats.skipped++;
        } else {
          await this.db.parentPushDelivery.updateMany({
            where,
            data: { status: "sent", sentAt: doneAt, lastError: null },
          });
          stats.sent++;
        }
        continue;
      }

      const code = result.errorCode ?? "unknown";
      const lastError = shortError(code, result.errorMessage, row.token);
      const attempts = row.attempts + 1;

      if (PERMANENT_ERROR_CODES.has(code)) {
        await this.db.parentDevice.deleteMany({ where: { token: row.token } });
        await this.db.parentPushDelivery.updateMany({
          where,
          data: { status: "failed", attempts, nextAttemptAt: NEVER, lastError },
        });
        this.log.warn(`[push] removed device ${maskToken(row.token)} (${code})`);
        stats.failed++;
        continue;
      }

      if (attempts >= this.maxAttempts) {
        await this.db.parentPushDelivery.updateMany({
          where,
          data: { status: "failed", attempts, nextAttemptAt: NEVER, lastError },
        });
        stats.failed++;
      } else {
        await this.db.parentPushDelivery.updateMany({
          where,
          data: {
            status: "failed",
            attempts,
            nextAttemptAt: new Date(doneAt.getTime() + backoffDelayMs(attempts)),
            lastError,
          },
        });
        stats.retried++;
      }
    }
  }
}

/** Daily cleanup: deliveries older than 30 days. */
export async function cleanupOldPushDeliveries(
  db: Pick<Prisma.TransactionClient, "parentPushDelivery"> = prisma,
  now: Date = new Date()
): Promise<number> {
  const cutoff = new Date(now.getTime() - DELIVERY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const res = await db.parentPushDelivery.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return res.count;
}

// ── Process-wide dispatcher ────────────────────────────────────────────────

let active: PushDispatcher | null = null;

export function setActivePushDispatcher(dispatcher: PushDispatcher | null): void {
  active = dispatcher;
}

export function getActivePushDispatcher(): PushDispatcher | null {
  return active;
}

/** Called right after a check-in commits. Never throws, never awaited. */
export function kickPushDispatch(): void {
  try {
    active?.kick();
  } catch {
    // push must never affect a check-in
  }
}

/**
 * Builds the dispatcher from env. Never throws: missing or invalid
 * credentials disable push with ONE warning (no secrets) and notifications
 * are still stored.
 */
export async function initPushDispatcher(logger: PushLogger = console): Promise<PushDispatcher> {
  let client: PushMessagingClient | null = null;
  let reason = "";

  if (env.fcmEnabledSetting === false) {
    reason = "FCM_ENABLED=false";
  } else {
    const creds = loadFirebaseCredentials(
      env.FIREBASE_SERVICE_ACCOUNT_PATH,
      env.FIREBASE_SERVICE_ACCOUNT_JSON
    );
    if (!creds.ok) {
      reason = creds.reason;
    } else {
      try {
        client = await createFirebaseMessagingClient(creds.credentials);
      } catch {
        reason = "Firebase credentials were rejected";
      }
    }
  }

  if (client) {
    logger.info(`[push] FCM enabled${env.fcmDryRun ? " (dry run: validateOnly)" : ""}`);
  } else if (env.NODE_ENV === "production") {
    logger.warn(
      `[push] WARNING: parent push notifications are DISABLED in production (${reason}). Notifications are still stored.`
    );
  } else {
    logger.warn(`[push] push disabled (${reason}); notifications are still stored.`);
  }

  const dispatcher = new PushDispatcher({
    db: prisma,
    client,
    dryRun: env.fcmDryRun,
    maxAttempts: env.PUSH_MAX_ATTEMPTS,
    logger,
  });
  setActivePushDispatcher(dispatcher);
  return dispatcher;
}
