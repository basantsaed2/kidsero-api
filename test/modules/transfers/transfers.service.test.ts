import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { RealtimeEvent, noopRealtimePublisher, setRealtimePublisher } from "../../../src/core/events/realtime-events";
import { studentIdentityRepository } from "../../../src/modules/students/student-identity.repository";
import {
  NO_PARENT_LINKED_MESSAGE,
  transfersService,
} from "../../../src/modules/transfers/transfers.service";
import { FakePhase2Db } from "../../helpers/fake-phase2-db";
import { parentsRepository } from "../../../src/modules/parents/parents.repository";
import { prisma } from "../../../src/prisma/client";

/**
 * Contract v1.3 §6.3 / §9.7: transfer requests with parent approval.
 * s1 is in oA with parents par1 + par2; s2 is in oA with no parent.
 * oA trips: tOld (no finished run → s1 is removed on a move) and tFin (a
 * finished run → kept as history).
 */
function seed(db: FakePhase2Db) {
  db.t.organizations.push(
    { id: "oA", name: "Future School", nameAr: "مدرسة المستقبل", status: "active" },
    { id: "oB", name: "Nile School", nameAr: "مدرسة النيل", status: "active" },
    { id: "oC", name: "Other School", nameAr: "مدرسة أخرى", status: "active" }
  );
  db.t.zones.push({ id: "z9" });
  db.t.students.push(
    { id: "s1", name: "Ahmed", studentCode: "STU-0001", organizationId: "oA", grade: "4", classroom: "C", zoneId: "z1" },
    { id: "s2", name: "Mona", studentCode: "STU-0002", organizationId: "oA", grade: "4", classroom: "C", zoneId: "z1" }
  );
  db.t.parentStudents.push({ parentId: "par1", studentId: "s1" }, { parentId: "par2", studentId: "s1" });
  db.t.devices.push({ parentId: "par1", token: "tok-1" });
  db.t.trips.push({ id: "tOld", organizationId: "oA" }, { id: "tFin", organizationId: "oA" });
  db.t.tripStudents.push(
    { tripId: "tOld", studentId: "s1", pickupPointId: "p1" },
    { tripId: "tFin", studentId: "s1", pickupPointId: "p1" }
  );
  db.t.tripRuns.push(
    { id: "r1", tripId: "tOld", organizationId: "oA", status: "notStarted" },
    { id: "r2", tripId: "tFin", organizationId: "oA", status: "finished" }
  );
}

const input = (studentId = "s1") => ({
  studentId,
  expectedFromOrganizationId: "oA",
  grade: "5",
  classroom: "A",
  zoneId: "z9",
});

describe("Student transfers with parent approval (contract v1.3 §6.3, §9.7)", () => {
  let db: FakePhase2Db;
  let events: RealtimeEvent[];

  beforeEach(() => {
    db = new FakePhase2Db().install();
    seed(db);
    events = [];
    setRealtimePublisher({ publish: (e) => events.push(...e), disconnectOrganization: () => undefined });
  });

  afterEach(() => {
    db.uninstall();
    setRealtimePublisher(noopRealtimePublisher);
  });

  const s1 = () => db.t.students.find((s) => s.id === "s1")!;

  it("unlink: the LAST parent unlinking cancels pending requests in the same transaction; an earlier unlink keeps them", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    assert.equal(await parentsRepository.unlinkChild("par1", "s1"), 1);
    assert.equal(db.t.transfers.find((x) => x.id === tr.id)!.status, "pending", "par2 is still linked");

    assert.equal(await parentsRepository.unlinkChild("par1", "s1"), 0, "not linked anymore: nothing happens");
    assert.equal(db.t.transfers.find((x) => x.id === tr.id)!.status, "pending");

    assert.equal(await parentsRepository.unlinkChild("par2", "s1"), 1);
    const row = db.t.transfers.find((x) => x.id === tr.id)!;
    assert.equal(row.status, "canceled");
    assert.ok(row.decidedAt instanceof Date);
    assert.equal(db.t.students.find((x) => x.id === "s1")!.organizationId, "oA", "the student does not move");
  });

  it("unlink: a failure after the delete rolls back the link and the cancel", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    await parentsRepository.unlinkChild("par1", "s1");
    const model = (prisma as unknown as { studentTransferRequest: { updateMany: unknown } }).studentTransferRequest;
    const orig = model.updateMany;
    model.updateMany = async () => {
      throw new Error("db down");
    };
    try {
      await assert.rejects(() => parentsRepository.unlinkChild("par2", "s1"), /db down/);
    } finally {
      model.updateMany = orig;
    }
    assert.ok(db.t.parentStudents.some((l) => l.parentId === "par2" && l.studentId === "s1"), "link restored");
    assert.equal(db.t.transfers.find((x) => x.id === tr.id)!.status, "pending");
  });

  it("request: 409 when no parent is linked; nothing is created", async () => {
    await assert.rejects(
      () => transfersService.requestTransfer("oB", input("s2")),
      (e: unknown) => e instanceof ConflictError && e.message === NO_PARENT_LINKED_MESSAGE
    );
    assert.equal(db.t.transfers.length, 0);
    assert.equal(db.t.notifications.length, 0);
  });

  it("request: 409 when the student is already in this organization or moved meanwhile", async () => {
    await assert.rejects(() => transfersService.requestTransfer("oA", input()), ConflictError);
    await assert.rejects(
      () => transfersService.requestTransfer("oB", { ...input(), expectedFromOrganizationId: "oC" }),
      (e: unknown) => e instanceof ConflictError && /retry/.test(e.message)
    );
  });

  it("request: pending §6.3 object; the student does not move; transferRequest notification + push + event for EVERY parent", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    assert.equal(tr.status, "pending");
    assert.deepEqual(tr.student, { id: "s1", name: "Ahmed", studentCode: "STU-0001" });
    assert.deepEqual(tr.fromOrganization, { id: "oA", name: "Future School", nameAr: "مدرسة المستقبل" });
    assert.deepEqual(tr.toOrganization, { id: "oB", name: "Nile School", nameAr: "مدرسة النيل" });
    assert.equal(tr.grade, "5");
    assert.equal(tr.classroom, "A");
    assert.equal(tr.zoneId, "z9");
    assert.equal(tr.decidedAt, null);
    assert.equal(s1().organizationId, "oA");

    assert.deepEqual(
      db.t.notifications.map((n) => [n.parentId, n.alertType, n.referenceId, n.runId, n.tripId, n.pickupPointId]),
      [
        ["par1", "transferRequest", tr.id, null, null, null],
        ["par2", "transferRequest", tr.id, null, null, null],
      ]
    );
    assert.equal(db.t.deliveries.length, 1, "one push per device (par1 has one)");
    assert.deepEqual(events, [{ name: "transfer:request", parentIds: ["par1", "par2"], payload: tr }]);
  });

  it("request: 409 when a pending request already exists (from any organization)", async () => {
    await transfersService.requestTransfer("oB", input());
    await assert.rejects(
      () => transfersService.requestTransfer("oC", input()),
      (e: unknown) => e instanceof ConflictError && /pending/.test(e.message)
    );
    assert.equal(db.t.transfers.length, 1);
  });

  it("organization view: only requests TO this organization; cancel 404 for another org, 409 when not pending", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    const listB = await transfersService.listForOrganization("oB", {});
    assert.deepEqual(listB.items.map((i) => i.id), [tr.id]);
    assert.deepEqual((await transfersService.listForOrganization("oA", {})).items, []);

    await assert.rejects(() => transfersService.cancelByOrganization("oA", tr.id), NotFoundError);
    assert.deepEqual(await transfersService.cancelByOrganization("oB", tr.id), {});
    assert.equal(db.t.transfers[0]!.status, "canceled");
    assert.equal(s1().organizationId, "oA", "the student stays");
    await assert.rejects(() => transfersService.cancelByOrganization("oB", tr.id), ConflictError);
  });

  it("parent view: pending requests of linked children only; 404 for another parent", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    assert.deepEqual((await transfersService.listPendingForParent("par2")).map((t) => t.id), [tr.id]);
    assert.deepEqual(await transfersService.listPendingForParent("par9"), []);
    await assert.rejects(() => transfersService.accept("par9", tr.id), NotFoundError);
    await assert.rejects(() => transfersService.reject("par9", tr.id), NotFoundError);
  });

  it("reject: status rejected, the student stays; the second parent then gets 409", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    const out = await transfersService.reject("par1", tr.id);
    assert.equal(out.status, "rejected");
    assert.ok(out.decidedAt);
    assert.equal(s1().organizationId, "oA");
    await assert.rejects(() => transfersService.accept("par2", tr.id), ConflictError);
    await assert.rejects(() => transfersService.reject("par2", tr.id), ConflictError);
  });

  it("accept: moves the student with the request's placement; identity stays; old trips cleaned, history kept", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    const out = await transfersService.accept("par2", tr.id);
    assert.equal(out.status, "accepted");
    assert.ok(out.decidedAt);
    assert.equal(db.t.transfers[0]!.decidedByParentId, "par2");
    assert.deepEqual(
      { ...s1() },
      { id: "s1", name: "Ahmed", studentCode: "STU-0001", organizationId: "oB", grade: "5", classroom: "A", zoneId: "z9" }
    );
    assert.deepEqual(db.t.tripStudents.map((t) => t.tripId), ["tFin"]);
  });

  it("accept: two parents at the same time → exactly one wins, the other gets 409", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    const results = await Promise.allSettled([
      transfersService.accept("par1", tr.id),
      transfersService.accept("par2", tr.id),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(failed.reason instanceof ConflictError);
    assert.equal(s1().organizationId, "oB");
  });

  it("accept: 409 while the student is on an inProgress trip of the old organization; the request stays pending", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    db.t.tripRuns.find((r) => r.id === "r1")!.status = "inProgress";
    await assert.rejects(
      () => transfersService.accept("par1", tr.id),
      (e: unknown) => e instanceof ConflictError && /in progress/.test(e.message)
    );
    assert.equal(db.t.transfers[0]!.status, "pending");
    assert.equal(s1().organizationId, "oA");
    assert.equal(db.t.tripStudents.length, 2);
  });

  it("accept: inactive target organization or deleted zone → 409 and the request becomes canceled", async () => {
    const tr = await transfersService.requestTransfer("oB", input());
    db.t.organizations.find((o) => o.id === "oB")!.status = "inActive";
    await assert.rejects(
      () => transfersService.accept("par1", tr.id),
      (e: unknown) => e instanceof ConflictError && /canceled/.test(e.message)
    );
    assert.equal(db.t.transfers[0]!.status, "canceled");
    assert.equal(s1().organizationId, "oA");

    db.t.organizations.find((o) => o.id === "oB")!.status = "active";
    const tr2 = await transfersService.requestTransfer("oB", input());
    db.t.transfers.find((t) => t.id === tr2.id)!.zoneId = null; // zone deleted (SetNull)
    await assert.rejects(() => transfersService.accept("par1", tr2.id), ConflictError);
    assert.equal(db.t.transfers.find((t) => t.id === tr2.id)!.status, "canceled");
  });

  it("a pending request becomes canceled when the student leaves the current organization", async () => {
    await transfersService.requestTransfer("oB", input());
    assert.equal(await studentIdentityRepository.removeFromOrganization("oA", "s1"), 1);
    assert.equal(db.t.transfers[0]!.status, "canceled");
    assert.equal(s1().organizationId, null);
  });

  it("a failed request publishes no event", async () => {
    await assert.rejects(() => transfersService.requestTransfer("oB", input("s2")));
    assert.deepEqual(events, []);
  });
});
