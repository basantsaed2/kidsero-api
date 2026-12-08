/**
 * Read-only balance reconciliation (contract v1.3 Phase 3). Never fixes anything.
 *   npm run reconcile
 * Exit code 0: every balance matches its ledger. 1: at least one mismatch (listed). 2: error.
 */
import { prisma } from "../src/prisma/client";
import { reconcile } from "../src/modules/ledger/reconcile";

async function main(): Promise<number> {
  const mismatches = await reconcile(prisma);
  if (mismatches.length === 0) {
    console.log("[reconcile] OK: every department balance, payout and student wallet matches its ledger");
    return 0;
  }
  console.error(`[reconcile] ${mismatches.length} mismatch(es):`);
  for (const m of mismatches) {
    console.error(`  ${m.entityType} ${m.id}: ${m.check} (expected ${m.expected}, actual ${m.actual})`);
  }
  return 1;
}

main()
  .then(async (code) => {
    await prisma.$disconnect();
    process.exit(code);
  })
  .catch(async (err) => {
    console.error("[reconcile] failed:", err instanceof Error ? err.message : err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(2);
  });
