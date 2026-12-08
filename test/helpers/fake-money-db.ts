import { Prisma } from "@prisma/client";
import { prisma } from "../../src/prisma/client";

/**
 * In-memory stand-in for the Prisma models used by parent plans,
 * subscriptions and payments. Tests never touch MySQL.
 *
 * - `$queryRaw` (SELECT ... FOR UPDATE on parents) takes a per-parent lock that
 *   is held until the surrounding `$transaction` ends, like InnoDB.
 * - Writes inside a transaction are staged and only applied on commit, so a
 *   thrown error rolls everything back.
 * - Unique indexes: payments.id, payments.paymobTransactionId,
 *   parent_subscriptions.paymentId.
 */

type Row = Record<string, unknown>;

function p2002(target: string) {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: Prisma.prismaVersion.client,
    meta: { target },
  });
}

function matchValue(value: unknown, cond: unknown): boolean {
  if (cond !== null && typeof cond === "object" && !(cond instanceof Date) && !(cond instanceof Prisma.Decimal)) {
    const c = cond as Record<string, unknown>;
    if ("gte" in c && !(String(value) >= String(c.gte))) return false;
    if ("lt" in c && !(String(value) < String(c.lt))) return false;
    if ("lte" in c && !(String(value) <= String(c.lte))) return false;
    if ("in" in c && !(c.in as unknown[]).includes(value)) return false;
    if ("not" in c && value === c.not) return false;
    if ("contains" in c && !String(value ?? "").includes(String(c.contains))) return false;
    return true;
  }
  return value === cond || (value === undefined && cond === null);
}

export class FakeMoneyDb {
  plans = new Map<string, Row>();
  subscriptions: Row[] = [];
  payments = new Map<string, Row>();
  links: Array<{ parentId: string; studentId: string }> = [];
  parents = new Map<string, Row>();
  private locks = new Map<string, Promise<void>>();
  private seq = 0;

  private originals: Record<string, unknown> = {};

  match(row: Row, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;
    for (const [k, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (k === "OR") {
        if (!(cond as Row[]).some((w) => this.match(row, w))) return false;
        continue;
      }
      if (k === "parent") {
        // parent: { children: { some: { studentId } } }
        const sid = ((cond as Row).children as Row).some as Row;
        if (!this.links.some((l) => l.parentId === row.parentId && l.studentId === sid.studentId)) return false;
        continue;
      }
      if (!matchValue(row[k], cond)) return false;
    }
    return true;
  }

  private sortSubs(rows: Row[]) {
    return [...rows].sort((a, b) => String(b.endDate).localeCompare(String(a.endDate)));
  }

  /** Model API bound to a staging area (tx) or applied directly (no tx). */
  private models(stage: Array<() => void> | null) {
    const apply = (fn: () => void) => (stage ? stage.push(fn) : fn());
    const db = this;
    const pendingPayments = new Map<string, Row>();
    const pendingSubs: Row[] = [];
    const view = {
      payment: (id: string) => pendingPayments.get(id) ?? db.payments.get(id),
    };

    return {
      parent: {
        findUnique: async ({ where }: { where: { id: string } }) => db.parents.get(where.id) ?? null,
      },
      parentStudent: {
        findUnique: async ({ where }: { where: { parentId_studentId: { parentId: string; studentId: string } } }) => {
          const w = where.parentId_studentId;
          return db.links.some((l) => l.parentId === w.parentId && l.studentId === w.studentId) ? { id: "link" } : null;
        },
      },
      parentPlan: {
        findUnique: async ({ where }: { where: { id: string } }) => db.plans.get(where.id) ?? null,
      },
      parentSubscription: {
        findFirst: async ({ where }: { where: Row }) =>
          db.sortSubs([...db.subscriptions, ...pendingSubs].filter((s) => db.match(s, where)))[0] ?? null,
        count: async ({ where }: { where: Row }) => [...db.subscriptions, ...pendingSubs].filter((s) => db.match(s, where)).length,
        create: async ({ data }: { data: Row }) => {
          if ([...db.subscriptions, ...pendingSubs].some((s) => s.paymentId === data.paymentId)) throw p2002("payment_id");
          const row = { createdAt: new Date(), ...data };
          pendingSubs.push(row);
          apply(() => db.subscriptions.push(row));
          return row;
        },
      },
      payment: {
        findUnique: async ({ where }: { where: { id: string } }) => view.payment(where.id) ?? null,
        findFirst: async ({ where }: { where: Row }) =>
          [...db.payments.values()].find((p) => db.match(p, where)) ?? null,
        create: async ({ data }: { data: Row }) => {
          const id = (data.id as string) ?? `pay-${++db.seq}`;
          if (view.payment(id)) throw p2002("PRIMARY");
          const row: Row = { claimedAt: null, claimedRef: null, paymobTransactionId: null, paymobOrderId: null, paidAt: null, createdAt: new Date(), currency: "EGP", status: "pending", ...data, id };
          pendingPayments.set(id, row);
          apply(() => db.payments.set(id, row));
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Row }) => {
          const cur = view.payment(where.id);
          if (!cur) throw new Error("not found");
          const next = { ...cur, ...data };
          pendingPayments.set(where.id, next);
          apply(() => db.payments.set(where.id, next));
          return next;
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const cur = view.payment(where.id as string);
          if (!cur || !db.match(cur, where)) return { count: 0 };
          if (data.paymobTransactionId && [...db.payments.values()].some((p) => p.id !== cur.id && p.paymobTransactionId === data.paymobTransactionId)) {
            throw p2002("paymob_transaction_id");
          }
          const next = { ...cur, ...data };
          pendingPayments.set(cur.id as string, next);
          apply(() => db.payments.set(cur.id as string, next));
          return { count: 1 };
        },
      },
    };
  }

  /** Installs the fake on the shared prisma client. Call restore() in afterEach. */
  install() {
    const direct = this.models(null);
    for (const [name, model] of Object.entries(direct)) {
      this.originals[name] = (prisma as unknown as Row)[name];
      Object.defineProperty(prisma, name, { value: model, configurable: true });
    }
    this.originals.$transaction = (prisma as unknown as Row).$transaction;
    Object.defineProperty(prisma, "$transaction", {
      configurable: true,
      value: async (fn: (tx: unknown) => Promise<unknown>) => {
        const stage: Array<() => void> = [];
        const held: Array<() => void> = [];
        const tx = {
          ...this.models(stage),
          $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const parentId = String(values[0]);
            if (!strings.join("?").includes("FOR UPDATE")) throw new Error("unexpected raw query");
            while (this.locks.has(parentId)) await this.locks.get(parentId);
            let release!: () => void;
            this.locks.set(parentId, new Promise<void>((r) => (release = r)));
            held.push(() => {
              this.locks.delete(parentId);
              release();
            });
            return [{ id: parentId }];
          },
        };
        try {
          const out = await fn(tx);
          for (const w of stage) w();
          return out;
        } finally {
          for (const r of held) r();
        }
      },
    });
    return this;
  }

  restore() {
    for (const [name, value] of Object.entries(this.originals)) {
      Object.defineProperty(prisma, name, { value, configurable: true });
    }
  }
}
