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
 * of this run and (b) are currently in the trip's organization are notified,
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
        student: { organizationId: params.organizationId, parentLinks: { some: {} } },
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
