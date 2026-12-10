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
 *   parent_subscriptions.paymentId, payment_methods.default_slot. The
 *   default_slot index is also checked at COMMIT (like InnoDB, where the second
 *   of two concurrent transactions fails), so a lost race throws P2002 and
 *   nothing of that transaction is applied.
 * - Payment includes: parent, parentPlan, paymentMethod.
 * - parentNotification / parentDevice / parentPushDelivery for the payment
 *   decision notifications (staged like the rest: a rollback leaves none).
 * - parentSubscription.updateMany (conditional extension), staged per tx.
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
  paymentMethods = new Map<string, Row>();
  links: Array<{ parentId: string; studentId: string }> = [];
  parents = new Map<string, Row>();
  students = new Map<string, Row>();
  walletTransactions: Row[] = [];
  auditLogs: Row[] = [];
  notifications: Row[] = [];
  devices: Array<{ parentId: string; token: string }> = [];
  deliveries: Row[] = [];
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
      if (k === "paymentMethod") {
        const m = row.paymentMethodId ? this.paymentMethods.get(row.paymentMethodId as string) : undefined;
        if (!m || !this.match(m, cond as Row)) return false;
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

  private withInclude(row: Row | null | undefined, include: Row | undefined): Row | null {
    if (!row) return null;
    if (!include) return row;
    const out: Row = { ...row };
    if (include.parent) out.parent = this.parents.get(row.parentId as string) ?? null;
    if (include.parentPlan) out.parentPlan = row.parentPlanId ? this.plans.get(row.parentPlanId as string) ?? null : null;
    if (include.student) out.student = row.studentId ? this.students.get(row.studentId as string) ?? null : null;
    if (include.paymentMethod) out.paymentMethod = row.paymentMethodId ? this.paymentMethods.get(row.paymentMethodId as string) ?? null : null;
    return out;
  }

  /** default_slot unique index over the given rows. */
  defaultSlotViolated(rows: Iterable<Row>): boolean {
    return [...rows].filter((m) => m.defaultSlot === true).length > 1;
  }

  /** Model API bound to a staging area (tx) or applied directly (no tx). */
  private models(stage: Array<() => void> | null) {
    const apply = (fn: () => void) => (stage ? stage.push(fn) : fn());
    const db = this;
    const pendingPayments = new Map<string, Row>();
    const pendingSubs: Row[] = [];
    const subUpdates = new Map<string, Row>();
    const subsView = () => [...db.subscriptions.map((s) => subUpdates.get(s.id as string) ?? s), ...pendingSubs];
    const pendingNotifications: Row[] = [];
    const pendingMethods = new Map<string, Row | null>();
    const view = {
      payment: (id: string) => pendingPayments.get(id) ?? db.payments.get(id),
      method: (id: string) => (pendingMethods.has(id) ? pendingMethods.get(id) ?? undefined : db.paymentMethods.get(id)),
      methods: () => {
        const all = new Map(db.paymentMethods);
        for (const [id, row] of pendingMethods) {
          if (row) all.set(id, row);
          else all.delete(id);
        }
        return [...all.values()];
      },
    };
    const sortMethods = (rows: Row[], orderBy: unknown) => {
      const keys = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []) as Row[];
      return [...rows].sort((a, b) => {
        for (const o of keys) {
          const [k, dir] = Object.entries(o)[0] as [string, string];
          const av = a[k] instanceof Date ? (a[k] as Date).getTime() : (a[k] as number | string | boolean);
          const bv = b[k] instanceof Date ? (b[k] as Date).getTime() : (b[k] as number | string | boolean);
          if (av === bv) continue;
          const cmp = av! > bv! ? 1 : -1;
          return dir === "desc" ? -cmp : cmp;
        }
        return 0;
      });
    };
    const writeMethod = (id: string, row: Row | null) => {
      pendingMethods.set(id, row);
      apply(() => {
        if (row) db.paymentMethods.set(id, row);
        else db.paymentMethods.delete(id);
      });
    };
    const checkDefaultNow = () => {
      if (db.defaultSlotViolated(view.methods())) throw p2002("payment_methods_default_slot_key");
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
          db.sortSubs(subsView().filter((s) => db.match(s, where)))[0] ?? null,
        count: async ({ where }: { where: Row }) => subsView().filter((s) => db.match(s, where)).length,
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          // Applied at commit against the committed row, re-checking the condition (like InnoDB's
          // row lock + re-read), so a stale conditional update can never overwrite a newer value.
          const rows = subsView().filter((s) => db.match(s, where));
          for (const s of rows) {
            const next = { ...s, ...data };
            if (pendingSubs.includes(s)) Object.assign(s, data);
            else subUpdates.set(s.id as string, next);
            apply(() => {
              const i = db.subscriptions.findIndex((x) => x.id === s.id);
              if (i < 0 || !db.match(db.subscriptions[i]!, where)) throw new Error("conditional subscription update lost (stale)");
              db.subscriptions[i] = { ...db.subscriptions[i]!, ...data };
            });
          }
          return { count: rows.length };
        },
        create: async ({ data }: { data: Row }) => {
          if ([...db.subscriptions, ...pendingSubs].some((s) => s.paymentId === data.paymentId)) throw p2002("payment_id");
          const row = { createdAt: new Date(), ...data };
          pendingSubs.push(row);
          apply(() => db.subscriptions.push(row));
          return row;
        },
      },
      parentNotification: {
        create: async ({ data }: { data: Row }) => {
          const row = { createdAt: new Date(), ...data };
          pendingNotifications.push(row);
          apply(() => db.notifications.push(row));
          return row;
        },
        findMany: async ({ where }: { where?: Row }) =>
          [...db.notifications, ...pendingNotifications]
            .filter((n) => db.match(n, where))
            .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
            .map((n) => ({ ...n, student: n.studentId ? { name: `Student ${n.studentId}` } : null, trip: null, pickupPoint: null })),
        count: async ({ where }: { where?: Row } = {}) => [...db.notifications, ...pendingNotifications].filter((n) => db.match(n, where)).length,
      },
      parentDevice: {
        findMany: async ({ where }: { where: { parentId: { in: string[] } } }) =>
          db.devices.filter((d) => where.parentId.in.includes(d.parentId)),
      },
      parentPushDelivery: {
        createMany: async ({ data }: { data: Row[] }) => {
          apply(() => db.deliveries.push(...data));
          return { count: data.length };
        },
      },
      paymentMethod: {
        findUnique: async ({ where }: { where: { id: string } }) => view.method(where.id) ?? null,
        findMany: async ({ where, skip, take, orderBy }: { where?: Row; skip?: number; take?: number; orderBy?: unknown }) => {
          const rows = sortMethods(view.methods().filter((m) => db.match(m, where)), orderBy);
          return rows.slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take);
        },
        count: async ({ where }: { where?: Row } = {}) => view.methods().filter((m) => db.match(m, where)).length,
        create: async ({ data }: { data: Row }) => {
          const id = (data.id as string) ?? `pm-${++db.seq}`;
          if (view.method(id)) throw p2002("PRIMARY");
          const now = new Date(Date.now() + db.seq++);
          const row: Row = { logo: null, isDefault: false, defaultSlot: null, environment: null, secretKeyEncrypted: null, hmacEncrypted: null, publicKey: null, integrationId: null, callbackUrl: null, createdAt: now, updatedAt: now, ...data, id };
          writeMethod(id, row);
          checkDefaultNow();
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Row }) => {
          const cur = view.method(where.id);
          if (!cur) throw new Prisma.PrismaClientKnownRequestError("Record not found", { code: "P2025", clientVersion: Prisma.prismaVersion.client });
          const next = { ...cur, ...data, updatedAt: new Date() };
          writeMethod(where.id, next);
          checkDefaultNow();
          return next;
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const rows = view.methods().filter((m) => db.match(m, where));
          for (const m of rows) writeMethod(m.id as string, { ...m, ...data });
          return { count: rows.length };
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const cur = view.method(where.id);
          if (!cur) throw new Error("not found");
          writeMethod(where.id, null);
          return cur;
        },
      },
      payment: {
        findUnique: async ({ where, include }: { where: { id: string }; include?: Row }) =>
          db.withInclude(view.payment(where.id), include),
        findFirst: async ({ where }: { where: Row }) =>
          [...db.payments.values()].find((p) => db.match(p, where)) ?? null,
        findMany: async ({ where, skip, take, include }: { where?: Row; skip?: number; take?: number; include?: Row }) => {
          const rows = [...db.payments.values()]
            .filter((p) => db.match(p, where))
            .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime());
          return rows.slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take).map((r) => db.withInclude(r, include));
        },
        count: async ({ where }: { where?: Row } = {}) => [...db.payments.values()].filter((p) => db.match(p, where)).length,
        create: async ({ data }: { data: Row }) => {
          const id = (data.id as string) ?? `pay-${++db.seq}`;
          if (view.payment(id)) throw p2002("PRIMARY");
          const row: Row = { claimedAt: null, claimedRef: null, paymobTransactionId: null, paymobOrderId: null, paidAt: null, createdAt: new Date(Date.now() + db.seq), currency: "EGP", status: "pending", paymentMethodId: null, receipt: null, rejectReason: null, decidedAt: null, decidedByAdminId: null, planName: null, planNameAr: null, durationDays: null, includesFinancial: null, includesTracking: null, ...data, id };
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
      student: {
        findUnique: async ({ where }: { where: { id: string } }) => db.students.get(where.id) ?? null,
        updateMany: async ({ where, data }: { where: { id: string; walletBalance?: { lte?: Prisma.Decimal } }; data: { walletBalance: { increment: Prisma.Decimal } } }) => {
          const s = db.students.get(where.id);
          if (!s) return { count: 0 };
          const cur = new Prisma.Decimal((s.walletBalance as Prisma.Decimal | number | string) ?? 0);
          if (where.walletBalance?.lte && cur.gt(where.walletBalance.lte)) return { count: 0 };
          const next = { ...s, walletBalance: cur.add(data.walletBalance.increment) };
          apply(() => db.students.set(where.id, next));
          return { count: 1 };
        },
      },
      walletTransaction: {
        create: async ({ data }: { data: Row }) => {
          const row = { createdAt: new Date(), ...data };
          apply(() => db.walletTransactions.push(row));
          return row;
        },
      },
      auditLog: {
        createMany: async ({ data }: { data: Row[] }) => {
          apply(() => db.auditLogs.push(...data));
          return { count: data.length };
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
          const snapshot = {
            payments: new Map(this.payments),
            methods: new Map(this.paymentMethods),
            subs: [...this.subscriptions],
            notifications: [...this.notifications],
            deliveries: [...this.deliveries],
          };
          const rollback = () => {
            this.payments = snapshot.payments;
            this.paymentMethods = snapshot.methods;
            this.subscriptions = snapshot.subs;
            this.notifications = snapshot.notifications;
            this.deliveries = snapshot.deliveries;
          };
          try {
            for (const w of stage) w();
          } catch (err) {
            rollback();
            throw err;
          }
          if (this.defaultSlotViolated(this.paymentMethods.values())) {
            rollback();
            throw p2002("payment_methods_default_slot_key");
          }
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
