/**
 * Student transfers with parent approval (contract v1.3 §6.3, §9.7).
 *
 * - An organization asks to take a student who is in another organization:
 *   a pending request is created with a transferRequest notification (+ push)
 *   for EVERY linked parent, in one transaction under a lock on the student
 *   row (at most one pending request per student).
 * - The first linked parent to decide wins (conditional update on status =
 *   pending); the other parent gets 409.
 * - Accept moves the student in the same transaction with the agreed move
 *   rules (409 while the student is on an inProgress trip of the old
 *   organization; otherwise removed from the old organization's trips that
 *   have no finished or inProgress run; history kept). Code, name, photo,
 *   parent phone (and later bracelet and wallet) stay.
 * - Accepting when the target organization is inactive or the target zone is
 *   gone (or the student already left the source organization) cancels the
 *   request and returns 409.
 */
import { TransferStatus } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { publishRealtime } from "../../core/events/realtime-events";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { prisma } from "../../prisma/client";
import {
  createStudentNotifications,
  findLinkedParents,
} from "../../services/notifications/parent-notifications";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { studentIdentityRepository } from "../students/student-identity.repository";
import { TransferRow, transfersRepository } from "./transfers.repository";

export const TRANSFER_SENT_MESSAGE = "Transfer request sent to the parent";
export const NO_PARENT_LINKED_MESSAGE = "No parent is linked to this student";
const NOT_PENDING_MESSAGE = "Transfer request is no longer pending";

/** The §6.3 transfer object. */
export function formatTransfer(t: TransferRow) {
  return {
    id: t.id,
    status: t.status,
    student: { id: t.student.id, name: t.student.name, studentCode: t.student.studentCode },
    fromOrganization: t.fromOrganization
      ? { id: t.fromOrganization.id, name: t.fromOrganization.name, nameAr: t.fromOrganization.nameAr }
      : null,
    toOrganization: {
      id: t.toOrganization.id,
      name: t.toOrganization.name,
      nameAr: t.toOrganization.nameAr,
    },
    grade: t.grade,
    classroom: t.classroom,
    zoneId: t.zoneId,
    createdAt: t.createdAt.toISOString(),
    decidedAt: t.decidedAt ? t.decidedAt.toISOString() : null,
  };
}

export const transfersService = {
  /**
   * POST /students/add-existing for a student who is in another organization.
   * `expectedFromOrganizationId` is the organization read before; a change in
   * between returns 409 (retry).
   */
  async requestTransfer(
    organizationId: string,
    input: {
      studentId: string;
      expectedFromOrganizationId: string;
      grade: string;
      classroom: string;
      zoneId: string;
    }
  ) {
    const { transfer, parentIds } = await prisma.$transaction(async (tx) => {
      const locked = await studentIdentityRepository.lockStudent(tx, input.studentId);
      if (!locked) throw new NotFoundError("Student not found");
      if (locked.organizationId === organizationId) {
        throw new ConflictError("Student is already in this organization");
      }
      if (locked.organizationId !== input.expectedFromOrganizationId) {
        throw new ConflictError("Student was changed by another request, please retry");
      }

      const parents = (await findLinkedParents(tx, [input.studentId])).get(input.studentId) ?? [];
      if (parents.length === 0) throw new ConflictError(NO_PARENT_LINKED_MESSAGE);

      const pending = await tx.studentTransferRequest.count({
        where: { studentId: input.studentId, status: "pending" },
      });
      if (pending > 0) {
        throw new ConflictError("A pending transfer request already exists for this student");
      }

      const created = await tx.studentTransferRequest.create({
        data: {
          studentId: input.studentId,
          fromOrganizationId: input.expectedFromOrganizationId,
          toOrganizationId: organizationId,
          grade: input.grade,
          classroom: input.classroom,
          zoneId: input.zoneId,
        },
        select: { id: true },
      });

      await createStudentNotifications(
        tx,
        [{
          studentId: input.studentId,
          alertType: "transferRequest",
          runId: null,
          tripId: null,
          pickupPointId: null,
          referenceId: created.id,
        }],
        new Map([[input.studentId, parents]])
      );

      const row = await transfersRepository.findById(tx, created.id);
      return { transfer: formatTransfer(row!), parentIds: parents };
    });

    kickPushDispatch();
    publishRealtime([{ name: "transfer:request", parentIds, payload: transfer }]);
    return transfer;
  },

  /** GET /api/organization/student-transfers — requests TO this organization. */
  async listForOrganization(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip } = parsePagination(query);
    const status = typeof query.status === "string" ? (query.status as TransferStatus) : undefined;
    const { items, total } = await transfersRepository.listForOrganization(organizationId, {
      status,
      skip,
      take: limit,
    });
    return buildPaginatedResult(items.map(formatTransfer), total, page, limit);
  },

  /** DELETE /api/organization/student-transfers/{id} — cancels a pending request of this org. */
  async cancelByOrganization(organizationId: string, id: string) {
    const existing = await transfersRepository.findForOrganization(organizationId, id);
    if (!existing) throw new NotFoundError("Transfer request not found");
    const count = await transfersRepository.decide(
      prisma,
      id,
      { status: "canceled", decidedAt: new Date() },
      { toOrganizationId: organizationId }
    );
    if (count === 0) throw new ConflictError(NOT_PENDING_MESSAGE);
    return {};
  },

  /** GET /api/parents/transfer-requests — pending requests for linked children. */
  async listPendingForParent(parentId: string) {
    const rows = await transfersRepository.listPendingForParent(parentId);
    return rows.map(formatTransfer);
  },

  /** POST /api/parents/transfer-requests/{id}/reject */
  async reject(parentId: string, id: string) {
    const existing = await transfersRepository.findForParent(parentId, id);
    if (!existing) throw new NotFoundError("Transfer request not found");
    const count = await transfersRepository.decide(prisma, id, {
      status: "rejected",
      decidedAt: new Date(),
      decidedByParentId: parentId,
    });
    if (count === 0) throw new ConflictError(NOT_PENDING_MESSAGE);
    const row = await transfersRepository.findById(prisma, id);
    return formatTransfer(row!);
  },

  /** POST /api/parents/transfer-requests/{id}/accept — moves the student. */
  async accept(parentId: string, id: string) {
    const existing = await transfersRepository.findForParent(parentId, id);
    if (!existing) throw new NotFoundError("Transfer request not found");
    if (existing.status !== "pending") throw new ConflictError(NOT_PENDING_MESSAGE);

    const now = new Date();
    const outcome = await prisma.$transaction(async (tx) => {
      // Same lock order as the request creation: the student row first.
      const student = await studentIdentityRepository.lockStudent(tx, existing.studentId);
      if (!student) throw new NotFoundError("Transfer request not found");

      const claimed = await transfersRepository.decide(tx, id, {
        status: "accepted",
        decidedAt: now,
        decidedByParentId: parentId,
      });
      if (claimed === 0) throw new ConflictError(NOT_PENDING_MESSAGE);

      // Sequential on purpose: an interactive transaction uses one connection.
      const target = await tx.organization.findUnique({
        where: { id: existing.toOrganizationId },
        select: { status: true },
      });
      const zone = existing.zoneId
        ? await tx.zone.findUnique({ where: { id: existing.zoneId }, select: { id: true } })
        : null;
      const stale =
        !target ||
        target.status !== "active" ||
        !zone ||
        student.organizationId !== existing.fromOrganizationId;
      if (stale) {
        await tx.studentTransferRequest.update({
          where: { id },
          data: { status: "canceled", decidedAt: now, decidedByParentId: null },
        });
        return "canceled" as const;
      }

      const moved = await studentIdentityRepository.moveStudentInTx(tx, {
        organizationId: existing.toOrganizationId,
        studentId: existing.studentId,
        previousOrganizationId: student.organizationId,
        grade: existing.grade,
        classroom: existing.classroom,
        zoneId: zone.id,
        keepTransferId: id,
      });
      if (moved === "inProgress") {
        throw new ConflictError(
          "Student is on a trip in progress in their current organization and cannot be moved now"
        );
      }
      if (moved === "conflict") {
        throw new ConflictError("Student was changed by another request, please retry");
      }
      return "accepted" as const;
    });

    if (outcome === "canceled") {
      throw new ConflictError(
        "The requesting organization or zone is no longer available; the transfer request was canceled"
      );
    }
    const row = await transfersRepository.findById(prisma, id);
    return formatTransfer(row!);
  },
};
