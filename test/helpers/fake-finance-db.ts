/**
 * In-memory stand-in for the Prisma client used by the Phase 3 code
 * (financial departments, catalog, purchases, wallets, payouts, blocks, audit,
 * idempotency, reconciliation) and the v1.7 Aboneh code (ride offers, driver
 * wallets). Tests never touch MySQL.
 *
 * It is a small generic engine over the query shapes the code uses: where
 * (equality, in, not, gt/gte/lt/lte, contains, OR/AND, to-one relation filters,
 * some/none), select / include (nested, with where and orderBy on to-many),
 * orderBy, skip/take, distinct, nested create, increment/decrement, aggregate,
 * groupBy, unique indexes (P2002).
 *
 * Transactions are NOT serialized: every operation yields to the event loop
 * first, so two concurrent transactions really interleave, like two MySQL
 * connections. Each transaction keeps an undo log and rolls back when its
 * callback throws. Correctness under concurrency therefore has to come from the
 * code's conditional updates, which is exactly what the tests check. The one
 * exception is SELECT ... FOR UPDATE on students by student_code (the payment
 * lock), which is held until the transaction ends, like InnoDB.
 */
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../src/prisma/client";

type Row = Record<string, any>;

interface Rel {
  model: string;
  kind: "one" | "many";
  /** one: local FK field; many: FK field on the other model */
  fk: string;
}

const RELATIONS: Record<string, Record<string, Rel>> = {
  Organization: { financialDepartments: { model: "FinancialDepartment", kind: "many", fk: "organizationId" } },
  FinancialDepartment: {
    organization: { model: "Organization", kind: "one", fk: "organizationId" },
    products: { model: "Product", kind: "many", fk: "departmentId" },
    categories: { model: "ProductCategory", kind: "many", fk: "departmentId" },
  },
  ProductCategory: {
    department: { model: "FinancialDepartment", kind: "one", fk: "departmentId" },
    products: { model: "Product", kind: "many", fk: "categoryId" },
  },
  Product: {
    department: { model: "FinancialDepartment", kind: "one", fk: "departmentId" },
    category: { model: "ProductCategory", kind: "one", fk: "categoryId" },
    variations: { model: "ProductVariation", kind: "many", fk: "productId" },
    purchaseItems: { model: "PurchaseItem", kind: "many", fk: "productId" },
  },
  ProductVariation: {
    product: { model: "Product", kind: "one", fk: "productId" },
    purchaseItems: { model: "PurchaseItem", kind: "many", fk: "variationId" },
  },
  Purchase: {
    department: { model: "FinancialDepartment", kind: "one", fk: "departmentId" },
    student: { model: "Student", kind: "one", fk: "studentId" },
    items: { model: "PurchaseItem", kind: "many", fk: "purchaseId" },
  },
  PurchaseItem: { purchase: { model: "Purchase", kind: "one", fk: "purchaseId" } },
  PurchaseBlock: {
    category: { model: "ProductCategory", kind: "one", fk: "categoryId" },
    product: { model: "Product", kind: "one", fk: "productId" },
  },
  Payout: { department: { model: "FinancialDepartment", kind: "one", fk: "departmentId" } },
  ParentStudent: {
    student: { model: "Student", kind: "one", fk: "studentId" },
    parent: { model: "Parent", kind: "one", fk: "parentId" },
  },
  Parent: { children: { model: "ParentStudent", kind: "many", fk: "parentId" } },
  ParentSubscription: { parent: { model: "Parent", kind: "one", fk: "parentId" } },
  Student: {},
  // Contract v1.7 (Aboneh): ride offers, driver wallets.
  RideOffer: {
    student: { model: "Student", kind: "one", fk: "studentId" },
    replies: { model: "RideOfferReply", kind: "many", fk: "offerId" },
  },
  RideOfferReply: {
    organization: { model: "Organization", kind: "one", fk: "organizationId" },
    driver: { model: "Driver", kind: "one", fk: "driverId" },
    vehicle: { model: "Vehicle", kind: "one", fk: "vehicleId" },
  },
};

/** accessor → model */
const ACCESSORS: Record<string, string> = {
  organization: "Organization",
  financialDepartment: "FinancialDepartment",
  productCategory: "ProductCategory",
  product: "Product",
  productVariation: "ProductVariation",
  purchase: "Purchase",
  purchaseItem: "PurchaseItem",
  purchaseBlock: "PurchaseBlock",
  payout: "Payout",
  departmentTransaction: "DepartmentTransaction",
  walletTransaction: "WalletTransaction",
  student: "Student",
  parent: "Parent",
  parentStudent: "ParentStudent",
  parentNotification: "ParentNotification",
  parentDevice: "ParentDevice",
  parentPushDelivery: "ParentPushDelivery",
  parentSubscription: "ParentSubscription",
  payment: "Payment",
  auditLog: "AuditLog",
  idempotencyKey: "IdempotencyKey",
  revokedToken: "RevokedToken",
  admin: "Admin",
  driver: "Driver",
  vehicle: "Vehicle",
  driverWalletTransaction: "DriverWalletTransaction",
  rideOffer: "RideOffer",
  rideOfferReply: "RideOfferReply",
  abonehSubscription: "AbonehSubscription",
};

/** Unique indexes: [fields] (compound key name = fields joined by "_"). */
const UNIQUES: Record<string, string[][]> = {
  FinancialDepartment: [["phone"]],
  Student: [["studentCode"]],
  Parent: [["phone"]],
  ParentStudent: [["parentId", "studentId"]],
  PurchaseBlock: [["parentId", "studentId", "targetKey"]],
  WalletTransaction: [["paymentId"], ["purchaseId"]],
  ParentSubscription: [["paymentId"]],
  IdempotencyKey: [["scope", "key"]],
  RevokedToken: [["jti"]],
  Payment: [["paymobTransactionId"]],
  RideOfferReply: [["offerId", "organizationId"]],
  AbonehSubscription: [["rideOfferId"]],
};

/** ON DELETE CASCADE foreign keys (child model, FK field), as in the schema. */
const CASCADES: Record<string, Array<[string, string]>> = {
  FinancialDepartment: [["ProductCategory", "departmentId"]],
  ProductCategory: [["PurchaseBlock", "categoryId"]],
  Product: [["ProductVariation", "productId"], ["PurchaseBlock", "productId"]],
  Purchase: [["PurchaseItem", "purchaseId"]],
};

const DEFAULTS: Record<string, () => Row> = {
  FinancialDepartment: () => ({ availableBalance: new Prisma.Decimal(0), pendingPayout: new Prisma.Decimal(0), logo: null }),
  Product: () => ({ isActive: true, image: null }),
  ProductVariation: () => ({ isActive: true }),
  Payout: () => ({ status: "pending", note: null, rejectReason: null, decidedAt: null, decidedByAdminId: null }),
  Student: () => ({ walletBalance: new Prisma.Decimal(0), organizationId: null, dailyPurchaseLimit: null, studentImage: null }),
  Purchase: () => ({ status: "accepted", rejectReason: null }),
  WalletTransaction: () => ({ paymentId: null, purchaseId: null, parentId: null }),
  Payment: () => ({ status: "pending", claimedAt: null, claimedRef: null, paidAt: null, currency: "EGP", paymobTransactionId: null }),
  IdempotencyKey: () => ({ responseStatus: null, responseBody: null }),
  PurchaseBlock: () => ({ categoryId: null, productId: null }),
  Driver: () => ({ walletBalance: new Prisma.Decimal(0) }),
  RideOffer: () => ({ status: "open" }),
  RideOfferReply: () => ({ status: "pending", note: null, driverId: null, vehicleId: null }),
  AbonehSubscription: () => ({ tripId: null, rideOfferId: null, feePercentage: null, platformFee: null, rejectReason: null, decidedAt: null }),
};

const isPlainObject = (v: unknown): v is Row =>
  v !== null && typeof v === "object" && !(v instanceof Date) && !(v instanceof Prisma.Decimal) && !Array.isArray(v);

function cmp(a: unknown, b: unknown): number {
  if (a instanceof Prisma.Decimal || b instanceof Prisma.Decimal) {
    return new Prisma.Decimal(a as Prisma.Decimal.Value).cmp(new Prisma.Decimal(b as Prisma.Decimal.Value));
  }
  if (a instanceof Date || b instanceof Date) return new Date(a as Date).getTime() - new Date(b as Date).getTime();
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function eq(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  return cmp(a, b) === 0;
}

function p2002(target: string) {
  return new Prisma.PrismaClientKnownRequestError(`Unique constraint failed on ${target}`, {
    code: "P2002",
    clientVersion: Prisma.prismaVersion.client,
    meta: { target },
  });
}

const tick = () => new Promise<void>((r) => setImmediate(r));

type Undo = () => void;

export class FakeFinanceDb {
  tables: Record<string, Row[]> = {};
  private originals: Record<string, PropertyDescriptor | undefined> = {};
  /** Throw from the given operation (e.g. "auditLog.createMany") once, to test rollback. */
  failOn: string | null = null;

  t(model: string): Row[] {
    return (this.tables[model] ??= []);
  }

  /** Insert seed rows (defaults applied, no uniqueness check). */
  seed(model: string, rows: Row[]): Row[] {
    const out = rows.map((r) => this.withDefaults(model, r));
    this.t(model).push(...out);
    return out;
  }

  private withDefaults(model: string, data: Row): Row {
    const now = new Date();
    return { id: randomUUID(), createdAt: now, updatedAt: now, ...(DEFAULTS[model]?.() ?? {}), ...data };
  }

  // ── where ────────────────────────────────────────────────────────────────
  match(model: string, row: Row, where: Row | undefined): boolean {
    if (!where) return true;
    for (const [k, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (k === "OR") {
        if (!(cond as Row[]).some((w) => this.match(model, row, w))) return false;
        continue;
      }
      if (k === "AND") {
        if (!(cond as Row[]).every((w) => this.match(model, row, w))) return false;
        continue;
      }
      const rel = RELATIONS[model]?.[k];
      if (rel) {
        if (!this.matchRelation(row, rel, cond as Row)) return false;
        continue;
      }
      // compound unique key, e.g. parentId_studentId: { parentId, studentId }
      if (k.includes("_") && isPlainObject(cond) && !(k in row)) {
        if (!this.match(model, row, cond)) return false;
        continue;
      }
      if (!this.matchValue(row[k], cond)) return false;
    }
    return true;
  }

  private matchValue(value: unknown, cond: unknown): boolean {
    if (!isPlainObject(cond)) return eq(value, cond);
    for (const [op, arg] of Object.entries(cond)) {
      if (arg === undefined) continue;
      switch (op) {
        case "in":
          if (!(arg as unknown[]).some((a) => eq(value, a))) return false;
          break;
        case "notIn":
          if ((arg as unknown[]).some((a) => eq(value, a))) return false;
          break;
        case "not":
          if (isPlainObject(arg) ? this.matchValue(value, arg) : eq(value, arg)) return false;
          break;
        case "gt":
          if (value == null || !(cmp(value, arg) > 0)) return false;
          break;
        case "gte":
          if (value == null || !(cmp(value, arg) >= 0)) return false;
          break;
        case "lt":
          if (value == null || !(cmp(value, arg) < 0)) return false;
          break;
        case "lte":
          if (value == null || !(cmp(value, arg) <= 0)) return false;
          break;
        case "contains":
          if (!String(value ?? "").includes(String(arg))) return false;
          break;
        case "equals":
          if (!eq(value, arg)) return false;
          break;
        default:
          throw new Error(`FakeFinanceDb: unsupported operator ${op}`);
      }
    }
    return true;
  }

  private related(row: Row, rel: Rel): Row[] {
    if (rel.kind === "one") {
      const id = row[rel.fk];
      return id == null ? [] : this.t(rel.model).filter((r) => r.id === id);
    }
    return this.t(rel.model).filter((r) => r[rel.fk] === row.id);
  }

  private matchRelation(row: Row, rel: Rel, cond: Row): boolean {
    const rows = this.related(row, rel);
    if (rel.kind === "one") {
      if (cond === null) return rows.length === 0;
      if ("is" in cond) return rows.length > 0 && this.match(rel.model, rows[0]!, cond.is);
      return rows.length > 0 && this.match(rel.model, rows[0]!, cond);
    }
    if ("some" in cond) return rows.some((r) => this.match(rel.model, r, cond.some));
    if ("none" in cond) return !rows.some((r) => this.match(rel.model, r, cond.none));
    if ("every" in cond) return rows.every((r) => this.match(rel.model, r, cond.every));
    throw new Error("FakeFinanceDb: unsupported to-many filter");
  }

  // ── shape ────────────────────────────────────────────────────────────────
  private order(model: string, rows: Row[], orderBy: unknown): Row[] {
    if (!orderBy) return rows;
    const specs = (Array.isArray(orderBy) ? orderBy : [orderBy]) as Row[];
    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        for (const [k, dir] of Object.entries(spec)) {
          if (typeof dir !== "string") continue; // relation order: ignored
          const c = cmp(a[k], b[k]);
          if (c !== 0) return dir === "desc" ? -c : c;
        }
      }
      return 0;
    });
  }

  shape(model: string, row: Row, args: { select?: Row; include?: Row }): Row {
    const pick = args.select ?? null;
    const out: Row = {};
    if (!pick) {
      for (const [k, v] of Object.entries(row)) out[k] = v;
    }
    const spec = pick ?? args.include ?? {};
    for (const [k, v] of Object.entries(spec)) {
      if (!v) continue;
      const rel = RELATIONS[model]?.[k];
      if (!rel) {
        if (pick) out[k] = row[k];
        continue;
      }
      const sub = v === true ? {} : (v as Row);
      let rows = this.related(row, rel);
      if (rel.kind === "many") {
        rows = rows.filter((r) => this.match(rel.model, r, sub.where));
        rows = this.order(rel.model, rows, sub.orderBy);
        out[k] = rows.map((r) => this.shape(rel.model, r, sub));
      } else {
        out[k] = rows[0] ? this.shape(rel.model, rows[0], sub) : null;
      }
    }
    return out;
  }

  // ── writes ───────────────────────────────────────────────────────────────
  private checkUnique(model: string, row: Row, ignore?: Row) {
    for (const fields of UNIQUES[model] ?? []) {
      if (fields.some((f) => row[f] == null)) continue;
      const clash = this.t(model).find((r) => r !== ignore && r !== row && fields.every((f) => eq(r[f], row[f])));
      if (clash) throw p2002(fields.join("_"));
    }
    if (this.t(model).some((r) => r !== ignore && r !== row && r.id === row.id)) throw p2002("PRIMARY");
  }

  private applyData(row: Row, data: Row) {
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (isPlainObject(v) && ("increment" in v || "decrement" in v)) {
        const base = new Prisma.Decimal((row[k] ?? 0) as Prisma.Decimal.Value);
        row[k] = "increment" in v ? base.add(v.increment) : base.sub(v.decrement);
      } else if (isPlainObject(v) && "set" in v) {
        row[k] = v.set;
      } else {
        row[k] = v;
      }
    }
    row.updatedAt = data.updatedAt ?? new Date();
  }

  private createRow(model: string, data: Row, undo: Undo[]): Row {
    const scalars: Row = {};
    const nested: Array<[string, Rel, Row[]]> = [];
    for (const [k, v] of Object.entries(data)) {
      const rel = RELATIONS[model]?.[k];
      if (rel && isPlainObject(v) && "create" in v) {
        nested.push([k, rel, (Array.isArray(v.create) ? v.create : [v.create]) as Row[]]);
      } else if (v instanceof Prisma.Decimal || typeof v !== "number" || !this.isDecimalField(k)) {
        scalars[k] = v;
      } else {
        scalars[k] = new Prisma.Decimal(v);
      }
    }
    const row = this.withDefaults(model, scalars);
    this.checkUnique(model, row);
    this.t(model).push(row);
    undo.push(() => {
      const i = this.t(model).indexOf(row);
      if (i >= 0) this.t(model).splice(i, 1);
    });
    for (const [, rel, items] of nested) {
      for (const item of items) this.createRow(rel.model, { ...item, [rel.fk]: row.id }, undo);
    }
    return row;
  }

  private isDecimalField(k: string) {
    return [
      "amount", "price", "total", "unitPrice", "lineTotal", "walletBalance", "availableBalance", "pendingPayout",
      "dailyPurchaseLimit", "suggestedPrice", "percentage", "feePercentage", "platformFee",
    ].includes(k);
  }

  // ── model API ────────────────────────────────────────────────────────────
  private modelApi(accessor: string, undo: Undo[]) {
    const model = ACCESSORS[accessor]!;
    const db = this;
    const guard = async (op: string) => {
      await tick();
      if (db.failOn === `${accessor}.${op}`) {
        db.failOn = null;
        throw new Error(`FakeFinanceDb: forced failure on ${accessor}.${op}`);
      }
    };
    const find = (args: Row = {}) => {
      let rows = this.t(model).filter((r) => this.match(model, r, args.where));
      rows = this.order(model, rows, args.orderBy);
      if (args.distinct) {
        const seen = new Set<string>();
        rows = rows.filter((r) => {
          const key = (args.distinct as string[]).map((f) => String(r[f])).join("|");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }
      if (args.skip) rows = rows.slice(args.skip);
      if (args.take !== undefined) rows = rows.slice(0, args.take);
      return rows;
    };
    const updateRows = (rows: Row[], data: Row) => {
      for (const row of rows) {
        const before = { ...row };
        this.applyData(row, data);
        try {
          this.checkUnique(model, row, row);
        } catch (e) {
          Object.keys(row).forEach((k) => delete row[k]);
          Object.assign(row, before);
          throw e;
        }
        undo.push(() => {
          Object.keys(row).forEach((k) => delete row[k]);
          Object.assign(row, before);
        });
      }
    };
    const removeRows = (rows: Row[], m: string = model) => {
      for (const row of rows) {
        const i = this.t(m).indexOf(row);
        if (i < 0) continue;
        this.t(m).splice(i, 1);
        undo.push(() => this.t(m).splice(Math.min(i, this.t(m).length), 0, row));
        for (const [child, fk] of CASCADES[m] ?? []) {
          removeRows(this.t(child).filter((c) => c[fk] === row.id), child);
        }
      }
    };
    const sumOf = (rows: Row[], fields: Row | undefined) => {
      if (!fields) return undefined;
      const out: Row = {};
      for (const f of Object.keys(fields)) {
        if (rows.length === 0) {
          out[f] = null;
          continue;
        }
        if (typeof rows[0]![f] === "number") out[f] = rows.reduce((s, r) => s + (r[f] as number), 0);
        else out[f] = rows.reduce((s, r) => s.add(r[f] as Prisma.Decimal), new Prisma.Decimal(0));
      }
      return out;
    };

    return {
      findUnique: async (args: Row) => {
        await guard("findUnique");
        const row = this.t(model).find((r) => this.match(model, r, args.where));
        return row ? this.shape(model, row, args) : null;
      },
      findUniqueOrThrow: async (args: Row) => {
        await guard("findUniqueOrThrow");
        const row = this.t(model).find((r) => this.match(model, r, args.where));
        if (!row) {
          throw new Prisma.PrismaClientKnownRequestError("No record was found", {
            code: "P2025",
            clientVersion: Prisma.prismaVersion.client,
          });
        }
        return this.shape(model, row, args);
      },
      findFirst: async (args: Row = {}) => {
        await guard("findFirst");
        const row = find(args)[0];
        return row ? this.shape(model, row, args) : null;
      },
      findMany: async (args: Row = {}) => {
        await guard("findMany");
        return find(args).map((r) => this.shape(model, r, args));
      },
      count: async (args: Row = {}) => {
        await guard("count");
        return find({ where: args.where }).length;
      },
      aggregate: async (args: Row) => {
        await guard("aggregate");
        const rows = find({ where: args.where });
        return { _sum: sumOf(rows, args._sum), _count: { _all: rows.length } };
      },
      groupBy: async (args: Row) => {
        await guard("groupBy");
        const rows = find({ where: args.where });
        const groups = new Map<string, Row[]>();
        for (const r of rows) {
          const key = JSON.stringify((args.by as string[]).map((f) => r[f]));
          groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        return [...groups.values()].map((g) => {
          const out: Row = {};
          for (const f of args.by as string[]) out[f] = g[0]![f];
          if (args._sum) out._sum = sumOf(g, args._sum);
          return out;
        });
      },
      create: async (args: Row) => {
        await guard("create");
        const row = this.createRow(model, args.data, undo);
        return this.shape(model, row, args);
      },
      createMany: async (args: Row) => {
        await guard("createMany");
        const list = (Array.isArray(args.data) ? args.data : [args.data]) as Row[];
        for (const d of list) this.createRow(model, d, undo);
        return { count: list.length };
      },
      update: async (args: Row) => {
        await guard("update");
        const row = this.t(model).find((r) => this.match(model, r, args.where));
        if (!row) {
          throw new Prisma.PrismaClientKnownRequestError("Record to update not found", {
            code: "P2025",
            clientVersion: Prisma.prismaVersion.client,
          });
        }
        updateRows([row], args.data);
        return this.shape(model, row, args);
      },
      updateMany: async (args: Row) => {
        await guard("updateMany");
        const rows = find({ where: args.where });
        updateRows(rows, args.data);
        return { count: rows.length };
      },
      upsert: async (args: Row) => {
        await guard("upsert");
        const row = this.t(model).find((r) => this.match(model, r, args.where));
        if (row) {
          updateRows([row], args.update ?? {});
          return this.shape(model, row, args);
        }
        return this.shape(model, this.createRow(model, args.create, undo), args);
      },
      delete: async (args: Row) => {
        await guard("delete");
        const row = this.t(model).find((r) => this.match(model, r, args.where));
        if (!row) {
          throw new Prisma.PrismaClientKnownRequestError("Record to delete not found", {
            code: "P2025",
            clientVersion: Prisma.prismaVersion.client,
          });
        }
        removeRows([row]);
        return row;
      },
      deleteMany: async (args: Row = {}) => {
        await guard("deleteMany");
        const rows = find({ where: args.where });
        removeRows(rows);
        return { count: rows.length };
      },
    };
  }

  private locks = new Map<string, Promise<void>>();

  private client(undo: Undo[], onEnd?: Array<() => void>) {
    const c: Row = {};
    for (const accessor of Object.keys(ACCESSORS)) c[accessor] = this.modelApi(accessor, undo);
    c.$queryRaw = async (sql: TemplateStringsArray, ...values: unknown[]) => {
      await tick();
      if (onEnd && /students WHERE student_code = [^]*FOR UPDATE/.test(sql.join("?"))) {
        const key = String(values[0]);
        while (this.locks.has(key)) await this.locks.get(key);
        let release!: () => void;
        this.locks.set(key, new Promise<void>((r) => (release = r)));
        onEnd.push(() => {
          this.locks.delete(key);
          release();
        });
      }
      return [];
    };
    return c;
  }

  transactions = 0;
  rollbacks = 0;

  install(): this {
    const outside: Undo[] = [];
    const root = this.client(outside);
    root.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
      this.transactions++;
      const undo: Undo[] = [];
      const onEnd: Array<() => void> = [];
      try {
        return await fn(this.client(undo, onEnd));
      } catch (err) {
        this.rollbacks++;
        for (const u of undo.reverse()) u();
        throw err;
      } finally {
        for (const end of onEnd) end();
      }
    };
    for (const name of [...Object.keys(ACCESSORS), "$transaction", "$queryRaw"]) {
      this.originals[name] = Object.getOwnPropertyDescriptor(prisma, name);
      Object.defineProperty(prisma, name, { value: root[name], configurable: true, writable: true });
    }
    return this;
  }

  uninstall(): void {
    for (const [name, d] of Object.entries(this.originals)) {
      if (d) Object.defineProperty(prisma, name, d);
      else delete (prisma as unknown as Row)[name];
    }
  }
}
