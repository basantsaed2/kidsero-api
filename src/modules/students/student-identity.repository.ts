/**
 * Student identity repository — the ONLY unscoped (cross-tenant) access path
 * to the `students` table from the organization panel.
 *
 * Contract v2 §2.8: a student is one person on the whole platform. An
 * organization must be able to find a student that is NOT in it (in another
 * organization or in none) and place that student in itself. Those two
 * operations cannot go through `forTenant()` (which always filters by the
 * caller's organizationId), so they live here, with explicit organization
 * conditions in every query. The tenant extension itself is NOT weakened.
 *
 * Everything else (list, get, update, create) stays in `students.repository.ts`
 * and goes through `forTenant()`.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { schoolBusRequestsRepository } from "../school-bus-requests/school-bus-requests.repository";

const studentWithOrganizationSelect = {
  id: true,
  studentCode: true,
  name: true,
  studentImage: true,
  parentNum: true,
  organizationId: true,
  organization: { select: { id: true, name: true, nameAr: true } },
} satisfies Prisma.StudentSelect;

/** Run statuses that make a trip "still active" for the student. */
const ACTIVE_RUN_STATUSES = ["notStarted", "inProgress"] as const;

export const studentIdentityRepository = {
  /**
   * GET /students/existing — students NOT in `organizationId` (in another
   * organization or in none), matched by name (contains) or EXACT studentCode.
   */
  async searchOutsideOrganization(
    organizationId: string,
    opts: { search: string; skip: number; take: number }
  ) {
    return prisma.student.findMany({
      where: {
        AND: [
          // `organizationId != X` in SQL drops NULL rows, so NULL is listed explicitly.
          { OR: [{ organizationId: null }, { organizationId: { not: organizationId } }] },
          { OR: [{ name: { contains: opts.search } }, { studentCode: opts.search }] },
        ],
      },
      orderBy: [{ name: "asc" }, { studentCode: "asc" }],
      skip: opts.skip,
      take: opts.take,
      select: studentWithOrganizationSelect,
    });
  },

  /** Any student on the platform, with its current organization (or null). */
  findAnyById(studentId: string) {
    return prisma.student.findUnique({
      where: { id: studentId },
      select: studentWithOrganizationSelect,
    });
  },

  /** True when the student is on a trip of `organizationId` that has an inProgress run. */
  async isOnInProgressTrip(
    db: Prisma.TransactionClient,
    organizationId: string,
    studentId: string
  ): Promise<boolean> {
    const count = await db.tripStudent.count({
      where: {
        studentId,
        trip: { organizationId, runs: { some: { status: "inProgress" } } },
      },
    });
    return count > 0;
  },

  /**
   * True when the student is on a trip of `organizationId` that is not finished
   * or canceled: the trip is not canceled and it either has a notStarted /
   * inProgress run or is an unlimited repeat (its future runs are not generated yet).
   */
  async isOnActiveTrip(organizationId: string, studentId: string): Promise<boolean> {
    const count = await prisma.tripStudent.count({
      where: {
        studentId,
        trip: {
          organizationId,
          isCanceled: false,
          OR: [
            { runs: { some: { status: { in: [...ACTIVE_RUN_STATUSES] } } } },
            { frequency: "repeat", repeatType: "unlimited" },
          ],
        },
      },
    });
    return count > 0;
  },

  /**
   * POST /students/add-existing — places an existing student in `organizationId`
   * in ONE transaction. Identity fields (id, studentCode, name, studentImage,
   * parentNum) are never touched.
   *
   * When the student comes from another organization (provisional rule):
   *  - 409 (`"inProgress"`) if the student is on a trip of the old organization
   *    that has an inProgress run;
   *  - otherwise the student is removed from the old organization's trips that
   *    have no finished or inProgress run (trip_students rows deleted); rows of
   *    trips with finished runs stay as history.
   *
   * The placement update is conditional on the organizationId read before the
   * transaction, so a concurrent transfer cannot be silently overwritten.
   */
  async placeInOrganization(params: {
    organizationId: string;
    studentId: string;
    previousOrganizationId: string | null;
    grade: string;
    classroom: string;
    zoneId: string;
  }): Promise<"ok" | "inProgress" | "conflict"> {
    return prisma.$transaction((tx) => studentIdentityRepository.moveStudentInTx(tx, params));
  },

  /**
   * The placement move of `placeInOrganization`, inside a caller's transaction
   * (also used when a parent accepts a transfer request, v1.3 §6.3).
   * Every other pending transfer request of the student becomes canceled.
   */
  async moveStudentInTx(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      studentId: string;
      previousOrganizationId: string | null;
      grade: string;
      classroom: string;
      zoneId: string;
      /** Transfer request being accepted: not canceled. */
      keepTransferId?: string;
    }
  ): Promise<"ok" | "inProgress" | "conflict"> {
    {
      const prev = params.previousOrganizationId;

      if (prev) {
        if (await studentIdentityRepository.isOnInProgressTrip(tx, prev, params.studentId)) {
          return "inProgress" as const;
        }
        await tx.tripStudent.deleteMany({
          where: {
            studentId: params.studentId,
            trip: {
              organizationId: prev,
              runs: { none: { status: { in: ["finished", "inProgress"] } } },
            },
          },
        });
      }

      if (prev) {
        await schoolBusRequestsRepository.cancelPending(tx, {
          studentId: params.studentId,
          trip: { organizationId: prev },
        });
      }

      const updated = await tx.student.updateMany({
        where: { id: params.studentId, organizationId: prev },
        data: {
          organizationId: params.organizationId,
          grade: params.grade,
          classroom: params.classroom,
          zoneId: params.zoneId,
        },
      });
      if (updated.count !== 1) return "conflict" as const;

      // v1.3 decision: a pending transfer becomes canceled when the student moves.
      await tx.studentTransferRequest.updateMany({
        where: {
          studentId: params.studentId,
          status: "pending",
          ...(params.keepTransferId ? { id: { not: params.keepTransferId } } : {}),
        },
        data: { status: "canceled", decidedAt: new Date() },
      });
      return "ok" as const;
    }
  },

  /** Locks the student row (SELECT … FOR UPDATE) and returns its organization. */
  async lockStudent(
    tx: Prisma.TransactionClient,
    studentId: string
  ): Promise<{ id: string; organizationId: string | null } | null> {
    const rows = await tx.$queryRaw<Array<{ id: string; organizationId: string | null }>>`
      SELECT id, organization_id AS organizationId FROM students WHERE id = ${studentId} FOR UPDATE`;
    return rows[0] ?? null;
  },

  /**
   * DELETE /students/{id} — removes the student from `organizationId` only.
   * The person and studentCode stay. The explicit organizationId condition
   * keeps this from ever touching a student of another organization.
   */
  async removeFromOrganization(organizationId: string, studentId: string): Promise<number> {
    return prisma.$transaction(async (tx) => {
      const res = await tx.student.updateMany({
        where: { id: studentId, organizationId },
        data: { organizationId: null, grade: null, classroom: null, zoneId: null },
      });
      if (res.count > 0) {
        await schoolBusRequestsRepository.cancelPending(tx, { studentId, trip: { organizationId } });
        // v1.3 decision: a pending transfer becomes canceled when the student leaves.
        await tx.studentTransferRequest.updateMany({
          where: { studentId, status: "pending" },
          data: { status: "canceled", decidedAt: new Date() },
        });
      }
      return res.count;
    });
  },
};

export type StudentWithOrganization = NonNullable<
  Awaited<ReturnType<typeof studentIdentityRepository.findAnyById>>
>;
