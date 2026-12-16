/**
 * Parent-app notification rules (contract v2 §4.7, §2.15, §3.5).
 *
 * Notifications are created INSIDE the existing trip start / arrive / complete
 * transactions, so a failed insert rolls the check-in back. Those transitions
 * are conditional updates (WHERE status = expected), so a retried request
 * fails with 409 before reaching this code and can never duplicate rows.
 *
 * The rows are read through GET /api/parents/notifications. For push delivery
 * (extension, not in contract v2) one parent_push_deliveries outbox row per
 * device of the parent is created in the SAME transaction; the push
 * dispatcher sends them after the commit, so FCM never blocks a check-in.
 *
 * Rules, for each student of the trip that has a pickupPointId on this run
 * (stop order s), and for each parent linked to that student:
 *  - start:            s == 1          → driverComing (pickupPointId = the child's stop)
 *  - arrive at order k: s == k         → arrived      (pickupPointId = k's stop)
 *                       s == k + 1     → driverComing (pickupPointId = k's stop, the previous stop)
 *                       otherwise      → stopUpdated  (pickupPointId = k's stop)
 *  - complete at k:     s == k         → nothing (provisional: literal contract reading)
 *                       otherwise      → stopUpdated  (pickupPointId = k's stop)
 */
import { randomUUID } from "node:crypto";
import { ParentAlertType, Prisma } from "@prisma/client";
import { riderOfOrganizationWhere } from "../../modules/aboneh/aboneh-membership";

export type ParentNotificationEvent =
  | { kind: "start"; firstStop: { pickupPointId: string; order: number } }
  | { kind: "arrive" | "complete"; stop: { pickupPointId: string; order: number } };

export interface StudentStop {
  studentId: string;
  /** Pickup point of the student on this trip. */
  pickupPointId: string;
  /** Order of that pickup point on the run. */
  stopOrder: number;
}

export interface PlannedNotification {
  studentId: string;
  alertType: ParentAlertType;
  pickupPointId: string;
}

/** Pure rule evaluation (unit-tested). One entry per student, at most. */
export function planParentNotifications(
  event: ParentNotificationEvent,
  students: StudentStop[]
): PlannedNotification[] {
  const out: PlannedNotification[] = [];

  for (const s of students) {
    if (event.kind === "start") {
      if (s.stopOrder === event.firstStop.order) {
        out.push({ studentId: s.studentId, alertType: "driverComing", pickupPointId: s.pickupPointId });
      }
      continue;
    }

    const at = event.stop;
    if (event.kind === "arrive") {
      if (s.stopOrder === at.order) {
        out.push({ studentId: s.studentId, alertType: "arrived", pickupPointId: at.pickupPointId });
      } else if (s.stopOrder === at.order + 1) {
        out.push({ studentId: s.studentId, alertType: "driverComing", pickupPointId: at.pickupPointId });
      } else {
        out.push({ studentId: s.studentId, alertType: "stopUpdated", pickupPointId: at.pickupPointId });
      }
      continue;
    }

    // complete
    if (s.stopOrder !== at.order) {
      out.push({ studentId: s.studentId, alertType: "stopUpdated", pickupPointId: at.pickupPointId });
    }
  }

  return out;
}

/**
 * Creates the parent notifications for one trip event inside `tx`.
 *
 * Only students that (a) are on the trip with a pickupPointId that is a stop
 * of this run and (b) currently ride with the trip's organization are notified,
 * once per linked parent. Each notification gets one pending push delivery
 * per device token of that parent (none when the parent has no device).
 */
export async function createParentNotifications(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    tripId: string;
    runId: string;
    event: ParentNotificationEvent;
  }
): Promise<number> {
  // Sequential on purpose: interactive transactions use a single connection.
  const stops = await tx.tripRunPickupPoint.findMany({
    where: { runId: params.runId },
    select: { pickupPointId: true, order: true },
  });
  const tripStudents = await tx.tripStudent.findMany({
      where: {
        tripId: params.tripId,
        pickupPointId: { not: null },
        student: { ...riderOfOrganizationWhere(params.organizationId), parentLinks: { some: {} } },
      },
      select: {
        studentId: true,
        pickupPointId: true,
        student: { select: { parentLinks: { select: { parentId: true } } } },
      },
  });

  if (tripStudents.length === 0) return 0;

  const orderByStop = new Map(stops.map((s) => [s.pickupPointId, s.order]));
  const parentsByStudent = new Map<string, string[]>();
  const studentStops: StudentStop[] = [];

  for (const ts of tripStudents) {
    const order = ts.pickupPointId ? orderByStop.get(ts.pickupPointId) : undefined;
    if (!ts.pickupPointId || order === undefined) continue;
    studentStops.push({ studentId: ts.studentId, pickupPointId: ts.pickupPointId, stopOrder: order });
    parentsByStudent.set(
      ts.studentId,
      ts.student.parentLinks.map((l) => l.parentId)
    );
  }

  const planned = planParentNotifications(params.event, studentStops);
  const rows: Array<Prisma.ParentNotificationCreateManyInput & { id: string }> = [];
  for (const p of planned) {
    for (const parentId of parentsByStudent.get(p.studentId) ?? []) {
      rows.push({
        id: randomUUID(),
        parentId,
        studentId: p.studentId,
        runId: params.runId,
        tripId: params.tripId,
        pickupPointId: p.pickupPointId,
        alertType: p.alertType,
      });
    }
  }

  if (rows.length === 0) return 0;
  const res = await tx.parentNotification.createMany({ data: rows });
  await createPushDeliveries(tx, rows);
  return res.count;
}

/** Outbox rows: one pending delivery per (notification, device of its parent). */
async function createPushDeliveries(
  tx: Prisma.TransactionClient,
  notifications: Array<{ id: string; parentId: string }>
): Promise<number> {
  const parentIds = [...new Set(notifications.map((n) => n.parentId))];
  const devices = await tx.parentDevice.findMany({
    where: { parentId: { in: parentIds } },
    select: { parentId: true, token: true },
  });
  if (devices.length === 0) return 0;

  const tokensByParent = new Map<string, string[]>();
  for (const d of devices) {
    tokensByParent.set(d.parentId, [...(tokensByParent.get(d.parentId) ?? []), d.token]);
  }

  const deliveries: Prisma.ParentPushDeliveryCreateManyInput[] = [];
  for (const n of notifications) {
    for (const token of tokensByParent.get(n.parentId) ?? []) {
      deliveries.push({ notificationId: n.id, parentId: n.parentId, token, status: "pending" });
    }
  }
  if (deliveries.length === 0) return 0;
  const res = await tx.parentPushDelivery.createMany({ data: deliveries });
  return res.count;
}

// ── Contract v1.3 §9.8: absent, arrivedHome, transferRequest ────────────────

/** One notification per linked parent of `studentId`. */
export interface StudentNotificationInput {
  studentId: string;
  alertType: Extract<ParentAlertType, "absent" | "arrivedHome" | "transferRequest" | "schoolBusRequest" | "braceletUsedByOther">;
  /** trip_run id; null when the notification is not about a trip. */
  runId: string | null;
  /** trip id; null like runId. */
  tripId: string | null;
  /** The child's stop; null for a transfer or a child without a stop. */
  pickupPointId: string | null;
  /** Request id for transferRequest and schoolBusRequest, else null. */
  referenceId: string | null;
}

/**
 * Linked parent ids per student. With `organizationId`, only students that are
 * currently in that organization are returned (trip notifications follow the
 * child's current organization, contract v2 §4.7).
 */
export async function findLinkedParents(
  tx: Prisma.TransactionClient,
  studentIds: readonly string[],
  organizationId?: string
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (studentIds.length === 0) return out;
  const links = await tx.parentStudent.findMany({
    where: {
      studentId: { in: [...new Set(studentIds)] },
      ...(organizationId ? { student: riderOfOrganizationWhere(organizationId) } : {}),
    },
    select: { studentId: true, parentId: true },
    orderBy: { createdAt: "asc" },
  });
  for (const l of links) out.set(l.studentId, [...(out.get(l.studentId) ?? []), l.parentId]);
  return out;
}

/**
 * Creates the notifications (+ push outbox rows) inside `tx`, one per linked
 * parent in `parentsByStudent`. Returns the number of notification rows.
 */
export async function createStudentNotifications(
  tx: Prisma.TransactionClient,
  items: readonly StudentNotificationInput[],
  parentsByStudent: Map<string, string[]>
): Promise<number> {
  const rows: Array<Prisma.ParentNotificationCreateManyInput & { id: string }> = [];
  for (const item of items) {
    for (const parentId of parentsByStudent.get(item.studentId) ?? []) {
      rows.push({
        id: randomUUID(),
        parentId,
        studentId: item.studentId,
        runId: item.runId,
        tripId: item.tripId,
        pickupPointId: item.pickupPointId,
        referenceId: item.referenceId,
        alertType: item.alertType,
      });
    }
  }
  if (rows.length === 0) return 0;
  const res = await tx.parentNotification.createMany({ data: rows });
  await createPushDeliveries(tx, rows);
  return res.count;
}

// ── Payment decisions (extension, not in the contract) ──────────────────────

/**
 * One paymentApproved / paymentRejected notification for the paying parent,
 * plus its push outbox rows, inside the approve / reject transaction (the
 * conditional update on `pending` runs first, so a retry never duplicates it).
 * studentId, runId, tripId and pickupPointId are null; referenceId = payment id.
 */
export async function createPaymentNotification(
  tx: Prisma.TransactionClient,
  input: {
    parentId: string;
    paymentId: string;
    studentId?: string | null;
    alertType: Extract<ParentAlertType, "paymentApproved" | "paymentRejected">;
  }
): Promise<string> {
  const id = randomUUID();
  await tx.parentNotification.create({
    data: {
      id,
      parentId: input.parentId,
      studentId: input.studentId ?? null,
      runId: null,
      tripId: null,
      pickupPointId: null,
      referenceId: input.paymentId,
      alertType: input.alertType,
    },
  });
  await createPushDeliveries(tx, [{ id, parentId: input.parentId }]);
  return id;
}
