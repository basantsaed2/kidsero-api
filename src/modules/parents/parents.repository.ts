/**
 * Parent app repository (contract v2 Part 4).
 *
 * Parents are platform-wide accounts, so these queries use the base client.
 * Every query is bounded by the caller's parentId (from the JWT) or, for the
 * children's trips, by the child's CURRENT organizationId.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { organizationBrandSelect } from "../organizations/organization-brand";
import { DeviceInput, registerParentDeviceSafely } from "./parent-devices";

const childSelect = {
  id: true,
  name: true,
  studentCode: true,
  studentImage: true,
  grade: true,
  classroom: true,
  organizationId: true,
  organization: { select: organizationBrandSelect },
  // Contract v1.7: the Aboneh organizations the child also rides with.
  abonehSubscriptions: { where: { status: "accepted" }, select: { organizationId: true } },
} satisfies Prisma.StudentSelect;

const pointNameSelect = {
  pickupPointName: true,
  pickupPointNameAr: true,
} satisfies Prisma.PickupPointSelect;

export const parentsRepository = {
  findById(id: string) {
    return prisma.parent.findUnique({ where: { id } });
  },

  findByPhone(phone: string) {
    return prisma.parent.findUnique({ where: { phone }, select: { id: true } });
  },

  /** Students by studentCode, platform-wide (a parent links by code). */
  findStudentsByCodes(codes: string[]) {
    return prisma.student.findMany({
      where: { studentCode: { in: codes } },
      select: { id: true, studentCode: true },
    });
  },

  /**
   * Creates the parent and (optionally) registers the device in one
   * transaction. A device failure is logged and does not block the signup.
   */
  create(data: {
    name: string;
    phone: string;
    alternativePhone: string | null;
    password: string;
    device?: DeviceInput | null;
  }) {
    return prisma.$transaction(async (tx) => {
      const parent = await tx.parent.create({
        data: {
          name: data.name,
          phone: data.phone,
          alternativePhone: data.alternativePhone,
          password: data.password,
        },
      });
      if (data.device) {
        await registerParentDeviceSafely(tx, parent.id, data.device);
      }
      return parent;
    });
  },

  update(
    id: string,
    data: { name?: string; phone?: string; alternativePhone?: string | null; password?: string; image?: string | null }
  ) {
    return prisma.parent.update({ where: { id }, data });
  },

  findLinkedStudentIds(parentId: string, studentIds: string[]) {
    return prisma.parentStudent.findMany({
      where: { parentId, studentId: { in: studentIds } },
      select: { studentId: true },
    });
  },

  /**
   * Links the children and stores the photo of each one, in one transaction.
   * The student rows are locked first, so two parents sending a photo at the
   * same time replace each other's in turn. Returns the replaced photos.
   */
  linkChildren(parentId: string, children: Array<{ studentId: string; image: string }>): Promise<string[]> {
    const ids = children.map((c) => c.studentId);
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM students WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      const before = await tx.student.findMany({ where: { id: { in: ids } }, select: { studentImage: true } });
      await tx.parentStudent.createMany({ data: ids.map((studentId) => ({ parentId, studentId })) });
      for (const c of children) {
        await tx.student.update({ where: { id: c.studentId }, data: { studentImage: c.image } });
      }
      return before.flatMap((s) => (s.studentImage ? [s.studentImage] : []));
    });
  },

  /**
   * DELETE /children/{studentId}. One transaction: lock the student row (the
   * same lock as transfer create/accept, so two parents unlinking at once are
   * serialized), delete the link, and when no linked parent is left cancel the
   * student's pending transfer requests (nobody could accept them anymore).
   */
  async unlinkChild(parentId: string, studentId: string): Promise<number> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM students WHERE id = ${studentId} FOR UPDATE`;
      const res = await tx.parentStudent.deleteMany({ where: { parentId, studentId } });
      if (res.count === 0) return 0;
      const remaining = await tx.parentStudent.count({ where: { studentId } });
      if (remaining === 0) {
        await tx.studentTransferRequest.updateMany({
          where: { studentId, status: "pending" },
          data: { status: "canceled", decidedAt: new Date() },
        });
        await tx.abonehSubscription.updateMany({
          where: { studentId, status: "pending" },
          data: { status: "canceled" },
        });
      }
      return res.count;
    });
  },

  async isLinked(parentId: string, studentId: string): Promise<boolean> {
    const link = await prisma.parentStudent.findUnique({
      where: { parentId_studentId: { parentId, studentId } },
      select: { id: true },
    });
    return link !== null;
  },

  /** The parent's children, oldest link first. */
  async findChildren(parentId: string) {
    const links = await prisma.parentStudent.findMany({
      where: { parentId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { student: { select: childSelect } },
    });
    return links.map((l) => l.student);
  },

  /**
   * Lazily creates today's run for unlimited-repeat trips of `organizationIds`
   * that carry one of `studentIds` (same idempotent generation the driver app
   * does when it lists trips), so the parent home can show them.
   */
  async ensureTodayRuns(organizationIds: string[], studentIds: string[], today: string) {
    if (studentIds.length === 0 || organizationIds.length === 0) return;
    const trips = await prisma.trip.findMany({
      where: {
        organizationId: { in: organizationIds },
        isCanceled: false,
        frequency: "repeat",
        repeatType: "unlimited",
        startDate: { lte: today },
        students: { some: { studentId: { in: studentIds } } },
        runs: { none: { date: today } },
      },
      select: { id: true, organizationId: true, driverId: true, coordinatorId: true },
    });
    if (trips.length === 0) return;
    await prisma.tripRun.createMany({
      data: trips.map((t) => ({
        organizationId: t.organizationId,
        tripId: t.id,
        date: today,
        status: "notStarted" as const,
        driverId: t.driverId,
        coordinatorId: t.coordinatorId,
      })),
      skipDuplicates: true,
    });
  },

  /**
   * Non-canceled runs of the organizations the child currently rides with (the
   * school and any Aboneh) that carry the child.
   * When `date` is provided, filters to that date (YYYY-MM-DD); otherwise returns all runs.
   * Includes the run snapshot and the route stops (used before the run starts).
   */
  findTodayRunsForStudent(organizationIds: string[], studentId: string, date?: string) {
    return prisma.tripRun.findMany({
      where: {
        organizationId: { in: organizationIds },
        ...(date ? { date } : {}),
        status: { not: "canceled" },
        trip: { isCanceled: false, students: { some: { studentId } } },
      },
      orderBy: [{ date: "desc" }, { trip: { startTime: "asc" } }, { id: "asc" }],
      select: {
        id: true,
        date: true,
        status: true,
        // Contract v1.3 §9.6: this child's mark on the run (at most one row).
        attendances: { where: { studentId }, select: { status: true } },
        pickupPoints: {
          orderBy: { order: "asc" },
          select: {
            pickupPointId: true,
            order: true,
            status: true,
            arrivedAt: true,
            completedAt: true,
            pickupPoint: { select: pointNameSelect },
          },
        },
        trip: {
          select: {
            rideName: true,
            rideNameAr: true,
            rideType: true,
            startTime: true,
            students: { where: { studentId }, select: { pickupPointId: true } },
            route: {
              select: {
                routePickupPoints: {
                  orderBy: { order: "asc" },
                  select: {
                    pickupPointId: true,
                    order: true,
                    pickupPoint: { select: pointNameSelect },
                  },
                },
              },
            },
          },
        },
      },
    });
  },

  /** The child's stop on the first of today's trips (by start time), or null. */
  async findTodayPickupPointId(
    organizationIds: string[],
    studentId: string,
    today: string
  ): Promise<string | null> {
    const row = await prisma.tripStudent.findFirst({
      where: {
        studentId,
        trip: {
          organizationId: { in: organizationIds },
          isCanceled: false,
          runs: { some: { date: today, status: { not: "canceled" } } },
        },
      },
      orderBy: [{ trip: { startTime: "asc" } }, { id: "asc" }],
      select: { pickupPointId: true },
    });
    return row?.pickupPointId ?? null;
  },

  async findNotifications(
    parentId: string,
    opts: { studentId?: string | undefined; skip: number; take: number }
  ) {
    const where: Prisma.ParentNotificationWhereInput = {
      parentId,
      ...(opts.studentId ? { studentId: opts.studentId } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.parentNotification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: opts.skip,
        take: opts.take,
        select: {
          id: true,
          alertType: true,
          studentId: true,
          runId: true,
          pickupPointId: true,
          referenceId: true,
          createdAt: true,
          student: { select: { name: true } },
          trip: { select: { rideName: true, rideNameAr: true } },
          pickupPoint: { select: pointNameSelect },
        },
      }),
      prisma.parentNotification.count({ where }),
    ]);
    return { items, total };
  },

  /** Stop orders for (runId, pickupPointId) pairs, from the run snapshots. */
  findRunStopOrders(pairs: Array<{ runId: string; pickupPointId: string }>) {
    if (pairs.length === 0) return Promise.resolve([]);
    return prisma.tripRunPickupPoint.findMany({
      where: { OR: pairs.map((p) => ({ runId: p.runId, pickupPointId: p.pickupPointId })) },
      select: { runId: true, pickupPointId: true, order: true },
    });
  },
};

export type ParentChildRow = Awaited<ReturnType<typeof parentsRepository.findChildren>>[number];
export type ParentTodayRun = Awaited<
  ReturnType<typeof parentsRepository.findTodayRunsForStudent>
>[number];
