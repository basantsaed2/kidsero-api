import { Prisma } from "@prisma/client";
import { PanelType } from "../../core/middlewares/auth.middleware";

/**
 * Audit trail of money movements (contract v1.3 Phase 3 addition). Rows are
 * written with the caller's transaction client, so they commit or roll back
 * together with the change they describe. Amounts are stored as decimal
 * strings ("12.50") so no precision is lost. Never pass secrets or card data.
 */
export interface AuditActor {
  panel: PanelType;
  id: string;
}

export interface AuditEntry {
  action: string;
  entityType: "student" | "financial_department" | "payout" | "driver";
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** Decimals become "12.50" (2 decimals), Dates ISO strings; everything else as JSON. */
function normalize(v: unknown): unknown {
  if (v instanceof Prisma.Decimal) return v.toFixed(2);
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, normalize(x)]));
  }
  return v;
}

function toJson(value: Record<string, unknown> | null): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (value === null) return Prisma.JsonNull;
  return normalize(value) as Prisma.InputJsonValue;
}

export const auditRepository = {
  async write(tx: Prisma.TransactionClient, actor: AuditActor, entries: AuditEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await tx.auditLog.createMany({
      data: entries.map((e) => ({
        actorPanel: actor.panel,
        actorId: actor.id,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        before: toJson(e.before),
        after: toJson(e.after),
      })),
    });
  },
};
