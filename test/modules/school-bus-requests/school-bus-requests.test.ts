import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { schoolBusRequestsRepository } from "../../../src/modules/school-bus-requests/school-bus-requests.repository";

/** A transaction that records what splitSchoolStudents writes (contract v1.7 §23). */
function fakeTx(opts: { pending?: Array<{ id: string; studentId: string; pickupPointId: string | null }>; onAboneh?: string[] }) {
  const created: string[] = [];
  const canceled: string[] = [];
  const moved: Array<[string, string | null]> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const tx = {
    schoolBusRequest: {
      findMany: async () => opts.pending ?? [],
      create: async ({ data }: { data: { studentId: string } }) => {
        created.push(data.studentId);
        return { id: `req-${data.studentId}` };
      },
      update: async ({ where, data }: { where: { id: string }; data: { pickupPointId: string | null } }) => {
        moved.push([where.id, data.pickupPointId]);
      },
      updateMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        canceled.push(...where.id.in);
        return { count: where.id.in.length };
      },
    },
    abonehSubscription: {
      findMany: async ({ where }: { where: { studentId: { in: string[] } } }) =>
        (opts.onAboneh ?? []).filter((id) => where.studentId.in.includes(id)).map((studentId) => ({ studentId })),
    },
    parentStudent: {
      findMany: async ({ where }: { where: { studentId: { in: string[] } } }) =>
        where.studentId.in.flatMap((studentId) => [{ parentId: "A", studentId }, { parentId: "B", studentId }]),
    },
    parentNotification: {
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        notifications.push(...data);
        return { count: data.length };
      },
    },
    parentDevice: { findMany: async () => [] },
    parentPushDelivery: { createMany: async () => ({ count: 0 }) },
  } as unknown as Prisma.TransactionClient;
  return { tx, created, canceled, moved, notifications };
}

const list = (...ids: string[]) => ids.map((studentId) => ({ studentId, pickupPointId: "p1" }));
const split = (tx: Prisma.TransactionClient, students: ReturnType<typeof list>, seated: string[] = []) =>
  schoolBusRequestsRepository.splitSchoolStudents(tx, {
    tripId: "t1",
    students,
    seatedIds: new Set(seated),
    today: "2026-12-15",
  });

describe("v1.7 §23 a school puts an Aboneh student on its trip", () => {
  it("asks every linked parent instead of seating the student; the others are seated", async () => {
    const f = fakeTx({ onAboneh: ["s1"] });
    assert.deepEqual((await split(f.tx, list("s1", "s2"))).map((s) => s.studentId), ["s2"]);
    assert.deepEqual(f.created, ["s1"]);
    assert.deepEqual(
      f.notifications.map((n) => [n.parentId, n.alertType, n.referenceId]),
      [["A", "schoolBusRequest", "req-s1"], ["B", "schoolBusRequest", "req-s1"]]
    );
  });

  it("no Aboneh subscription → no request", async () => {
    const f = fakeTx({});
    assert.equal((await split(f.tx, list("s1", "s2"))).length, 2);
    assert.deepEqual([f.created, f.notifications], [[], []]);
  });

  it("a student already seated is never asked", async () => {
    const f = fakeTx({ onAboneh: ["s1"] });
    assert.equal((await split(f.tx, list("s1"), ["s1"])).length, 1);
    assert.deepEqual(f.created, []);
  });

  it("a pending request is not repeated, follows the pickup point, and is canceled when the student is left out", async () => {
    const pending = [
      { id: "r1", studentId: "s1", pickupPointId: "p-old" },
      { id: "r2", studentId: "s2", pickupPointId: "p1" },
    ];
    const f = fakeTx({ pending, onAboneh: ["s1", "s2"] });
    assert.deepEqual(await split(f.tx, list("s1")), []);
    assert.deepEqual([f.created, f.canceled, f.moved], [[], ["r2"], [["r1", "p1"]]]);
  });
});
