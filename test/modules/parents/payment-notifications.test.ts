import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { parentsService } from "../../../src/modules/parents/parents.service";
import { FakeMoneyDb } from "../../helpers/fake-money-db";

/** GET /api/parents/notifications with payment notifications (studentId null, extension). */
describe("Parent notifications without a student (payment decisions)", () => {
  let db: FakeMoneyDb;

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    db.links.push({ parentId: "par-1", studentId: "s1" });
    const at = (m: number) => new Date(Date.UTC(2026, 11, 9, 9, m));
    db.notifications.push(
      { id: "n1", parentId: "par-1", studentId: "s1", runId: null, tripId: null, pickupPointId: null, referenceId: null, alertType: "absent", createdAt: at(1) },
      { id: "n2", parentId: "par-1", studentId: null, runId: null, tripId: null, pickupPointId: null, referenceId: "pay-1", alertType: "paymentApproved", createdAt: at(2) },
      { id: "n3", parentId: "par-2", studentId: null, runId: null, tripId: null, pickupPointId: null, referenceId: "pay-2", alertType: "paymentRejected", createdAt: at(3) }
    );
  });
  afterEach(() => db.restore());

  it("without a studentId filter: listed, with null student, trip and stop fields and referenceId = payment id", async () => {
    const r = await parentsService.listNotifications("par-1", {});
    assert.deepEqual(r.items.map((n) => n.id), ["n2", "n1"], "own notifications only, newest first");
    const p = r.items[0]!;
    assert.deepEqual(
      [p.alertType, p.studentId, p.studentName, p.tripId, p.pickupPointId, p.order, p.referenceId],
      ["paymentApproved", null, null, null, null, null, "pay-1"]
    );
    assert.equal(r.pagination.total, 2);
  });

  it("with a studentId filter: payment notifications are excluded", async () => {
    const r = await parentsService.listNotifications("par-1", { studentId: "s1" });
    assert.deepEqual(r.items.map((n) => n.id), ["n1"]);
    assert.equal(r.pagination.total, 1);
  });
});
