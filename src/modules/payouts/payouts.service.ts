import { PayoutRequester, Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../core/errors/app-error";
import { IdempotencyHandle, runIdempotent } from "../../core/middlewares/idempotency.middleware";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { forDepartment, prisma } from "../../prisma/client";
import { AuditActor, auditRepository } from "../audit/audit.repository";
import { financialDepartmentsRepository } from "../financial-departments/financial-departments.repository";
import { ledgerRepository } from "../ledger/ledger.repository";
import { PayoutWithDepartment, payoutsRepository } from "./payouts.repository";
import { AdminPayoutListQuery, PayoutListQuery, PayoutRequestInput } from "./payouts.schema";

export const ORG_REQUESTS_PAYOUTS_MESSAGE = "The organization requests payouts for this department";
export const DEPARTMENT_REQUESTS_PAYOUTS_MESSAGE = "This department requests its own payouts";
export const INSUFFICIENT_DEPARTMENT_BALANCE_MESSAGE = "Amount is above the available balance";
export const PAYOUT_NOT_PENDING_MESSAGE = "Payout is not pending";

/** Contract v1.3 §5.4 payout object (decidedByAdminId is stored, not returned). */
export function formatPayout(p: PayoutWithDepartment) {
  return {
    id: p.id,
    amount: moneyToNumber(p.amount),
    status: p.status,
    requestedBy: p.requestedBy,
    note: p.note,
    financialDepartment: {
      id: p.department.id,
      name: p.department.name,
      nameAr: p.department.nameAr,
      isOutsource: p.department.isOutsource,
    },
    organization: {
      id: p.department.organization.id,
      name: p.department.organization.name,
      nameAr: p.department.organization.nameAr,
    },
    createdAt: p.createdAt,
    decidedAt: p.decidedAt,
    rejectReason: p.rejectReason,
  };
}

const balancesOf = (d: { availableBalance: Prisma.Decimal; pendingPayout: Prisma.Decimal }) => ({
  availableBalance: d.availableBalance,
  pendingPayout: d.pendingPayout,
});

async function listPayouts(db: Parameters<typeof payoutsRepository.list>[0], where: Prisma.PayoutWhereInput, query: PayoutListQuery) {
  const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
  if (query.status) where.status = query.status;
  const { items, total } = await payoutsRepository.list(db, where, skip, limit);
  return buildPaginatedResult(items.map(formatPayout), total, page, limit);
}

export const payoutsService = {
  /**
   * POST /api/organization/financial-departments/{id}/payouts (requestedBy
   * organization, department must NOT be outsource) and POST
   * /api/financial/payouts (requestedBy department, department must be
   * outsource). One transaction: conditional move availableBalance →
   * pendingPayout, pending payout, payoutHold ledger row, audit, stored
   * idempotent response.
   */
  async request(
    actor: AuditActor,
    departmentId: string,
    input: PayoutRequestInput,
    requestedBy: PayoutRequester,
    idempotency?: IdempotencyHandle
  ) {
    const amount = toDecimal(input.amount);
    const expectOutsource = requestedBy === "department";

    const checkPreconditions = (d: { isOutsource: boolean; availableBalance: Prisma.Decimal } | null) => {
      if (!d) throw new NotFoundError("Financial department not found");
      if (d.isOutsource !== expectOutsource) {
        throw new ForbiddenError(expectOutsource ? ORG_REQUESTS_PAYOUTS_MESSAGE : DEPARTMENT_REQUESTS_PAYOUTS_MESSAGE);
      }
      if (d.availableBalance.lessThan(amount)) {
        throw new BadRequestError(INSUFFICIENT_DEPARTMENT_BALANCE_MESSAGE, [
          { field: "amount", message: INSUFFICIENT_DEPARTMENT_BALANCE_MESSAGE },
        ]);
      }
    };
    checkPreconditions(await financialDepartmentsRepository.balances(prisma, departmentId));

    return prisma.$transaction((tx) =>
      runIdempotent(tx, idempotency, 201, async () => {
        const held = await financialDepartmentsRepository.holdForPayout(tx, departmentId, amount, expectOutsource);
        if (held.count !== 1) {
          // Changed since the pre-check: report the condition that failed.
          checkPreconditions(await financialDepartmentsRepository.balances(tx, departmentId));
          throw new ConflictError("Financial department changed, please retry");
        }
        const after = (await financialDepartmentsRepository.balances(tx, departmentId))!;
        const payout = await payoutsRepository.create(tx, {
          departmentId,
          amount,
          status: "pending",
          requestedBy,
          requestedById: actor.id,
          note: input.note ?? null,
        });
        await ledgerRepository.addDepartmentTransaction(tx, {
          departmentId,
          type: "payoutHold",
          amount: amount.neg(),
          referenceId: payout.id,
        });
        await auditRepository.write(tx, actor, [
          {
            action: "payout.request",
            entityType: "payout",
            entityId: payout.id,
            before: null,
            after: { status: "pending", amount, departmentId, requestedBy },
          },
          {
            action: "department.payoutHold",
            entityType: "financial_department",
            entityId: departmentId,
            before: { availableBalance: after.availableBalance.add(amount), pendingPayout: after.pendingPayout.sub(amount) },
            after: balancesOf(after),
          },
        ]);
        return formatPayout(payout);
      })
    );
  },

  /** POST /api/superadmin/payouts/{id}/approve: the amount leaves pendingPayout for good. */
  approve(actor: AuditActor, id: string) {
    return payoutsService.decide(actor, id, "approved", null);
  },

  /** POST /api/superadmin/payouts/{id}/reject: the amount returns to availableBalance. */
  reject(actor: AuditActor, id: string, reason: string) {
    return payoutsService.decide(actor, id, "rejected", reason);
  },

  async decide(actor: AuditActor, id: string, status: "approved" | "rejected", reason: string | null) {
    return prisma.$transaction(async (tx) => {
      const claimed = await payoutsRepository.decide(tx, id, {
        status,
        decidedAt: new Date(),
        decidedByAdminId: actor.id,
        rejectReason: reason,
      });
      if (claimed.count !== 1) {
        const existing = await payoutsRepository.findById(tx, id);
        if (!existing) throw new NotFoundError("Payout not found");
        throw new ConflictError(PAYOUT_NOT_PENDING_MESSAGE);
      }
      const payout = (await payoutsRepository.findById(tx, id))!;
      const released =
        status === "approved"
          ? await financialDepartmentsRepository.releaseApproved(tx, payout.departmentId, payout.amount)
          : await financialDepartmentsRepository.releaseRejected(tx, payout.departmentId, payout.amount);
      if (released.count !== 1) {
        // pendingPayout no longer covers this payout: never go negative (rolls back).
        throw new ConflictError("Financial department balance does not match this payout");
      }
      if (status === "rejected") {
        await ledgerRepository.addDepartmentTransaction(tx, {
          departmentId: payout.departmentId,
          type: "payoutRejected",
          amount: payout.amount,
          referenceId: payout.id,
        });
      }
      const after = (await financialDepartmentsRepository.balances(tx, payout.departmentId))!;
      const before =
        status === "approved"
          ? { availableBalance: after.availableBalance, pendingPayout: after.pendingPayout.add(payout.amount) }
          : { availableBalance: after.availableBalance.sub(payout.amount), pendingPayout: after.pendingPayout.add(payout.amount) };
      await auditRepository.write(tx, actor, [
        {
          action: status === "approved" ? "payout.approve" : "payout.reject",
          entityType: "payout",
          entityId: payout.id,
          before: { status: "pending" },
          after: { status, decidedByAdminId: actor.id, ...(reason ? { rejectReason: reason } : {}) },
        },
        {
          action: status === "approved" ? "department.payoutApproved" : "department.payoutRejected",
          entityType: "financial_department",
          entityId: payout.departmentId,
          before,
          after: balancesOf(after),
        },
      ]);
      return formatPayout(payout);
    });
  },

  /** GET /api/superadmin/payouts (status, organizationId). */
  listForAdmin(query: AdminPayoutListQuery) {
    const where: Prisma.PayoutWhereInput = {};
    if (query.organizationId) where.department = { organizationId: query.organizationId };
    return listPayouts(prisma, where, query);
  },

  /** GET /api/organization/financial-departments/{id}/payouts. 404 for another organization's department. */
  async listForOrganizationDepartment(organizationId: string, departmentId: string, query: PayoutListQuery) {
    const department = await financialDepartmentsRepository.findById(organizationId, departmentId);
    if (!department) throw new NotFoundError("Financial department not found");
    return listPayouts(prisma, { departmentId }, query);
  },

  /** GET /api/financial/payouts: this department only (forDepartment scope). */
  listForDepartment(departmentId: string, query: PayoutListQuery) {
    return listPayouts(forDepartment(departmentId), {}, query);
  },
};
