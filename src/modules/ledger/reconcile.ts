import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Read-only reconciliation of every stored balance against its ledger
 * (contract v1.3 Phase 3 addition, `npm run reconcile`). It never writes.
 *
 * Department d:
 *  - availableBalance = Σ department_transactions.amount (sale +, payoutHold −, payoutRejected +)
 *  - pendingPayout    = Σ amount of its pending payouts
 *  - Σ sale rows      = Σ purchases.total
 * Payout p: one payoutHold of −amount; a rejected payout also one payoutRejected of +amount.
 * Student s:
 *  - walletBalance    = Σ charge − Σ purchase (wallet_transactions)
 *  - Σ purchase rows  = Σ purchases.total (accepted only: a rejected one moved no money)
 * Every balance must be ≥ 0.
 */
export interface Mismatch {
  entityType: "financial_department" | "student" | "payout";
  id: string;
  check: string;
  expected: string;
  actual: string;
}

type Db = Pick<
  PrismaClient,
  "financialDepartment" | "departmentTransaction" | "payout" | "purchase" | "student" | "walletTransaction"
>;

const D = (v: Prisma.Decimal | number | string | null | undefined) => new Prisma.Decimal(v ?? 0);
const fmt = (d: Prisma.Decimal) => d.toFixed(2);

function sumBy<K extends string>(rows: Array<Record<K, string> & { _sum: { amount?: Prisma.Decimal | null; total?: Prisma.Decimal | null } }>, key: K) {
  const m = new Map<string, Prisma.Decimal>();
  for (const r of rows) m.set(r[key], D(m.get(r[key])).add(D(r._sum.amount ?? r._sum.total)));
  return m;
}

export async function reconcile(db: Db): Promise<Mismatch[]> {
  const out: Mismatch[] = [];
  const check = (entityType: Mismatch["entityType"], id: string, name: string, expected: Prisma.Decimal, actual: Prisma.Decimal) => {
    if (!expected.equals(actual)) out.push({ entityType, id, check: name, expected: fmt(expected), actual: fmt(actual) });
  };
  const nonNegative = (entityType: Mismatch["entityType"], id: string, name: string, v: Prisma.Decimal) => {
    if (v.isNegative()) out.push({ entityType, id, check: `${name} >= 0`, expected: ">= 0", actual: fmt(v) });
  };

  // ── departments ─────────────────────────────────────────────────────────
  const [departments, ledger, sales, pending, purchasesByDept] = await Promise.all([
    db.financialDepartment.findMany({ select: { id: true, availableBalance: true, pendingPayout: true }, orderBy: { id: "asc" } }),
    db.departmentTransaction.groupBy({ by: ["departmentId"], _sum: { amount: true } }),
    db.departmentTransaction.groupBy({ by: ["departmentId"], where: { type: "sale" }, _sum: { amount: true } }),
    db.payout.groupBy({ by: ["departmentId"], where: { status: "pending" }, _sum: { amount: true } }),
    db.purchase.groupBy({ by: ["departmentId"], where: { status: "accepted" }, _sum: { total: true } }),
  ]);
  const ledgerSum = sumBy(ledger, "departmentId");
  const salesSum = sumBy(sales, "departmentId");
  const pendingSum = sumBy(pending, "departmentId");
  const purchaseDeptSum = sumBy(purchasesByDept, "departmentId");
  for (const d of departments) {
    check("financial_department", d.id, "availableBalance = Σ department_transactions", D(ledgerSum.get(d.id)), D(d.availableBalance));
    check("financial_department", d.id, "pendingPayout = Σ pending payouts", D(pendingSum.get(d.id)), D(d.pendingPayout));
    check("financial_department", d.id, "Σ sale transactions = Σ purchases", D(purchaseDeptSum.get(d.id)), D(salesSum.get(d.id)));
    nonNegative("financial_department", d.id, "availableBalance", D(d.availableBalance));
    nonNegative("financial_department", d.id, "pendingPayout", D(d.pendingPayout));
  }

  // ── payouts ─────────────────────────────────────────────────────────────
  const [payouts, payoutRows] = await Promise.all([
    db.payout.findMany({ select: { id: true, amount: true, status: true }, orderBy: { id: "asc" } }),
    db.departmentTransaction.groupBy({
      by: ["referenceId", "type"],
      where: { type: { in: ["payoutHold", "payoutRejected"] } },
      _sum: { amount: true },
    }),
  ]);
  const holds = new Map<string, Prisma.Decimal>();
  const returns = new Map<string, Prisma.Decimal>();
  for (const r of payoutRows) (r.type === "payoutHold" ? holds : returns).set(r.referenceId, D(r._sum.amount));
  for (const p of payouts) {
    check("payout", p.id, "payoutHold = −amount", D(p.amount).neg(), D(holds.get(p.id)));
    check("payout", p.id, "payoutRejected = amount when rejected", p.status === "rejected" ? D(p.amount) : D(0), D(returns.get(p.id)));
  }

  // ── student wallets ─────────────────────────────────────────────────────
  const [walletRows, purchasesByStudent] = await Promise.all([
    db.walletTransaction.groupBy({ by: ["studentId", "type"], _sum: { amount: true } }),
    db.purchase.groupBy({ by: ["studentId"], where: { status: "accepted" }, _sum: { total: true } }),
  ]);
  const charges = new Map<string, Prisma.Decimal>();
  const spent = new Map<string, Prisma.Decimal>();
  for (const r of walletRows) (r.type === "charge" ? charges : spent).set(r.studentId, D(r._sum.amount));
  const purchaseStudentSum = sumBy(purchasesByStudent, "studentId");
  const ledgerStudentIds = [...new Set([...charges.keys(), ...spent.keys(), ...purchaseStudentSum.keys()])];
  const students = await db.student.findMany({
    where: { OR: [{ walletBalance: { not: 0 } }, { id: { in: ledgerStudentIds } }] },
    select: { id: true, walletBalance: true },
    orderBy: { id: "asc" },
  });
  for (const s of students) {
    const expected = D(charges.get(s.id)).sub(D(spent.get(s.id)));
    check("student", s.id, "walletBalance = Σ charge − Σ purchase", expected, D(s.walletBalance));
    check("student", s.id, "Σ purchase transactions = Σ purchases", D(purchaseStudentSum.get(s.id)), D(spent.get(s.id)));
    nonNegative("student", s.id, "walletBalance", D(s.walletBalance));
  }

  return out;
}
