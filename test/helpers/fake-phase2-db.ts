/**
 * In-memory stand-in for the Prisma calls made by the Phase 2 code
 * (attendance, §9.8 notifications, transfers). Only the query shapes used by
 * that code are supported.
 *
 * - `$transaction(fn)` runs one transaction at a time (like the row locks the
 *   real code takes) and restores a snapshot when `fn` throws (rollback).
 * - `$queryRaw` answers the student `SELECT … FOR UPDATE` lock.
 */
import { prisma } from "../../src/prisma/client";

type Row = Record<string, any>;

export interface Phase2Tables {
  organizations: Row[];
  zones: Row[];
  students: Row[];
  parentStudents: Row[];
  trips: Row[];
  tripStudents: Row[];
  tripRuns: Row[];
  runStops: Row[];
  attendances: Row[];
  notifications: Row[];
  devices: Row[];
  deliveries: Row[];
  transfers: Row[];
  /** v1.7 rows canceled together with a placement change. */
  schoolBusRequests: Row[];
  abonehSubscriptions: Row[];
}

const MODELS = [
  "tripRun",
  "tripStudent",
  "tripRunPickupPoint",
  "tripAttendance",
  "parentStudent",
  "parentNotification",
  "parentDevice",
  "parentPushDelivery",
  "student",
  "studentTransferRequest",
  "schoolBusRequest",
  "abonehSubscription",
  "organization",
  "zone",
  "$transaction",
  "$queryRaw",
] as const;

function inList(value: unknown, cond: any): boolean {
  if (cond === undefined) return true;
  if (cond && typeof cond === "object" && "in" in cond) return cond.in.includes(value);
  if (cond && typeof cond === "object" && "not" in cond) return value !== cond.not;
  return value === cond;
}

let idSeq = 0;
const newId = (p: string) => `${p}-${++idSeq}`;

export class FakePhase2Db {
  t: Phase2Tables = {
    organizations: [],
    zones: [],
    students: [],
    parentStudents: [],
    trips: [],
    tripStudents: [],
    tripRuns: [],
    runStops: [],
    attendances: [],
    notifications: [],
    devices: [],
    deliveries: [],
    transfers: [],
    schoolBusRequests: [],
    abonehSubscriptions: [],
  };
  private queue: Promise<unknown> = Promise.resolve();
  private originals: Record<string, PropertyDescriptor | undefined> = {};
  transactions = 0;

  // ── helpers ──────────────────────────────────────────────────────────────
  private student(id: string) {
    return this.t.students.find((s) => s.id === id);
  }
  private org(id: string | null) {
    return id ? this.t.organizations.find((o) => o.id === id) : undefined;
  }
  /** `student` filter: a plain organizationId, or the v1.7 OR (placed in it, or subscribed to it). */
  private studentMatch(id: string, w: any): boolean {
    const s = this.student(id);
    if (!s) return false;
    if (w.OR) return w.OR.some((o: any) => this.studentMatch(id, o));
    const sub = w.abonehSubscriptions?.some;
    if (sub) {
      return this.t.abonehSubscriptions.some(
        (a) => a.studentId === id && a.organizationId === sub.organizationId && a.status === sub.status
      );
    }
    return s.organizationId === w.organizationId;
  }
  private transferView(tr: Row) {
    const s = this.student(tr.studentId)!;
    const org = (id: string | null) => {
      const o = this.org(id);
      return o ? { id: o.id, name: o.name, nameAr: o.nameAr } : null;
    };
    return {
      ...tr,
      student: { id: s.id, name: s.name, studentCode: s.studentCode },
      fromOrganization: org(tr.fromOrganizationId),
      toOrganization: org(tr.toOrganizationId),
    };
  }
  private transferMatch(tr: Row, w: any): boolean {
    if (w.id !== undefined && !inList(tr.id, w.id)) return false;
    if (w.status !== undefined && tr.status !== w.status) return false;
    if (w.studentId !== undefined && tr.studentId !== w.studentId) return false;
    if (w.toOrganizationId !== undefined && tr.toOrganizationId !== w.toOrganizationId) return false;
    const parentId = w.student?.parentLinks?.some?.parentId;
    if (parentId && !this.t.parentStudents.some((l) => l.parentId === parentId && l.studentId === tr.studentId)) {
      return false;
    }
    return true;
  }

  // ── models ───────────────────────────────────────────────────────────────
  private models() {
    const t = this.t;
    return {
      tripRun: {
        findFirst: async ({ where: w }: any) => {
          const r = t.tripRuns.find(
            (x) =>
              x.id === w.id &&
              (w.organizationId === undefined || x.organizationId === w.organizationId) &&
              (!w.OR || w.OR.some((o: any) => (o.driverId && x.driverId === o.driverId) || (o.coordinatorId && x.coordinatorId === o.coordinatorId)))
          );
          if (!r) return null;
          const trip = t.trips.find((x) => x.id === r.tripId)!;
          return { ...r, trip: { rideType: trip.rideType } };
        },
      },
      tripStudent: {
        findMany: async ({ where: w }: any) =>
          t.tripStudents
            .filter(
              (ts) =>
                ts.tripId === w.tripId &&
                (w.pickupPointId === undefined || ts.pickupPointId === w.pickupPointId) &&
                (!w.student || this.studentMatch(ts.studentId, w.student))
            )
            .map((ts) => ({ ...ts, student: { name: this.student(ts.studentId)!.name } }))
            .sort((a, b) => a.student.name.localeCompare(b.student.name)),
        count: async ({ where: w }: any) =>
          t.tripStudents.filter((ts) => {
            const trip = t.trips.find((x) => x.id === ts.tripId)!;
            const st = w.trip.runs.some.status;
            return (
              ts.studentId === w.studentId &&
              trip.organizationId === w.trip.organizationId &&
              t.tripRuns.some((r) => r.tripId === trip.id && r.status === st)
            );
          }).length,
        deleteMany: async ({ where: w }: any) => {
          const blocked: string[] = w.trip.runs.none.status.in;
          const before = t.tripStudents.length;
          t.tripStudents = t.tripStudents.filter((ts) => {
            const trip = t.trips.find((x) => x.id === ts.tripId)!;
            const del =
              ts.studentId === w.studentId &&
              trip.organizationId === w.trip.organizationId &&
              !t.tripRuns.some((r) => r.tripId === trip.id && blocked.includes(r.status));
            return !del;
          });
          return { count: before - t.tripStudents.length };
        },
      },
      tripRunPickupPoint: {
        updateMany: async ({ where: w, data }: any) => {
          let count = 0;
          for (const s of t.runStops) {
            if (s.runId === w.runId && s.pickupPointId === w.pickupPointId && s.status === w.status) {
              Object.assign(s, data);
              count++;
            }
          }
          return { count };
        },
      },
      tripAttendance: {
        findMany: async ({ where: w }: any) =>
          t.attendances
            .filter(
              (a) =>
                a.runId === w.runId &&
                inList(a.studentId, w.studentId) &&
                (w.status === undefined || a.status === w.status) &&
                (!w.run || t.tripRuns.find((r) => r.id === a.runId)?.status === w.run.status)
            )
            .map((a) => ({ ...a, student: { name: this.student(a.studentId)!.name } })),
        updateMany: async ({ where: w, data }: any) => {
          let count = 0;
          for (const a of t.attendances) {
            if (a.runId === w.runId && inList(a.studentId, w.studentId) && (w.status === undefined || a.status === w.status)) {
              Object.assign(a, data);
              count++;
            }
          }
          return { count };
        },
        createMany: async ({ data }: any) => {
          for (const d of data) {
            if (t.attendances.some((a) => a.runId === d.runId && a.studentId === d.studentId)) {
              throw Object.assign(new Error("Unique constraint (run_id, student_id)"), { code: "P2002" });
            }
            t.attendances.push({ id: newId("att"), ...d });
          }
          return { count: data.length };
        },
      },
      parentStudent: {
        count: async ({ where: w }: any) => t.parentStudents.filter((l) => l.studentId === w.studentId).length,
        deleteMany: async ({ where: w }: any) => {
          const before = t.parentStudents.length;
          t.parentStudents = t.parentStudents.filter((l) => !(l.parentId === w.parentId && l.studentId === w.studentId));
          return { count: before - t.parentStudents.length };
        },
        findMany: async ({ where: w }: any) =>
          t.parentStudents.filter(
            (l) =>
              inList(l.studentId, w.studentId) &&
              (!w.student || this.studentMatch(l.studentId, w.student))
          ),
      },
      parentNotification: {
        createMany: async ({ data }: any) => {
          t.notifications.push(...data.map((d: Row) => ({ ...d })));
          return { count: data.length };
        },
      },
      parentDevice: {
        findMany: async ({ where: w }: any) => t.devices.filter((d) => inList(d.parentId, w.parentId)),
      },
      parentPushDelivery: {
        createMany: async ({ data }: any) => {
          t.deliveries.push(...data);
          return { count: data.length };
        },
      },
      student: {
        updateMany: async ({ where: w, data }: any) => {
          const s = t.students.find((x) => x.id === w.id && x.organizationId === w.organizationId);
          if (!s) return { count: 0 };
          Object.assign(s, data);
          return { count: 1 };
        },
      },
      studentTransferRequest: {
        count: async ({ where: w }: any) => t.transfers.filter((tr) => this.transferMatch(tr, w)).length,
        create: async ({ data }: any) => {
          const row = {
            id: newId("tr"),
            status: "pending",
            decidedAt: null,
            decidedByParentId: null,
            createdAt: new Date(),
            ...data,
          };
          t.transfers.push(row);
          return { id: row.id };
        },
        findUnique: async ({ where: w }: any) => {
          const tr = t.transfers.find((x) => x.id === w.id);
          return tr ? this.transferView(tr) : null;
        },
        findFirst: async ({ where: w }: any) => {
          const tr = t.transfers.find((x) => this.transferMatch(x, w));
          return tr ? this.transferView(tr) : null;
        },
        findMany: async ({ where: w }: any) =>
          t.transfers.filter((x) => this.transferMatch(x, w)).map((x) => this.transferView(x)),
        updateMany: async ({ where: w, data }: any) => {
          let count = 0;
          for (const tr of t.transfers) {
            if (this.transferMatch(tr, w)) {
              Object.assign(tr, data);
              count++;
            }
          }
          return { count };
        },
        update: async ({ where: w, data }: any) => {
          const tr = t.transfers.find((x) => x.id === w.id)!;
          Object.assign(tr, data);
          return tr;
        },
      },
      schoolBusRequest: {
        updateMany: async ({ where: w, data }: any) => {
          const rows = t.schoolBusRequests.filter(
            (r) =>
              r.studentId === w.studentId &&
              r.status === w.status &&
              t.trips.find((x) => x.id === r.tripId)?.organizationId === w.trip.organizationId
          );
          rows.forEach((r) => Object.assign(r, data));
          return { count: rows.length };
        },
      },
      abonehSubscription: {
        updateMany: async ({ where: w, data }: any) => {
          const rows = t.abonehSubscriptions.filter((a) => a.studentId === w.studentId && a.status === w.status);
          rows.forEach((a) => Object.assign(a, data));
          return { count: rows.length };
        },
      },
      organization: {
        findUnique: async ({ where: w }: any) => this.org(w.id) ?? null,
      },
      zone: {
        findUnique: async ({ where: w }: any) => t.zones.find((z) => z.id === w.id) ?? null,
      },
    };
  }

  /** Installs the fake on the shared prisma client. Call `uninstall()` after. */
  install(): this {
    const models = this.models() as Record<string, unknown>;
    const client = {
      ...models,
      $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        const s = this.student(values[0] as string);
        return s ? [{ id: s.id, organizationId: s.organizationId }] : [];
      },
    };
    const $transaction = (fn: (tx: unknown) => Promise<unknown>) => {
      const run = this.queue.then(async () => {
        this.transactions++;
        const snapshot = structuredClone(this.t);
        try {
          return await fn(client);
        } catch (err) {
          Object.assign(this.t, snapshot); // in place: the model closures hold this.t
          throw err;
        }
      });
      this.queue = run.catch(() => undefined);
      return run;
    };
    const all: Record<string, unknown> = { ...client, $transaction };
    for (const name of MODELS) {
      this.originals[name] = Object.getOwnPropertyDescriptor(prisma, name);
      Object.defineProperty(prisma, name, { value: all[name], configurable: true, writable: true });
    }
    return this;
  }

  uninstall(): void {
    for (const name of MODELS) {
      const d = this.originals[name];
      if (d) Object.defineProperty(prisma, name, d);
      else delete (prisma as unknown as Record<string, unknown>)[name];
    }
  }
}
