import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPushMessage } from "../../../src/services/notifications/push-payload";

/** paymentApproved / paymentRejected (extension): visible ar/en, no student, referenceId = payment id. */
describe("Push payload: payment decisions (extension)", () => {
  const base = {
    token: "tok",
    notificationId: "n1",
    studentId: null,
    studentName: null,
    tripId: null,
    pickupPointId: null,
    referenceId: "pay-1",
    createdAt: new Date("2026-12-09T10:00:00Z"),
    childStopName: null,
    childStopNameAr: null,
    planName: "Pro",
    planNameAr: "برو",
  };

  for (const alertType of ["paymentApproved", "paymentRejected"] as const) {
    it(`${alertType}: visible in ar (default) and en with the plan name; empty student and trip data`, () => {
      const ar = buildPushMessage({ ...base, language: null, alertType }) as Record<string, any>;
      const en = buildPushMessage({ ...base, language: "en", alertType }) as Record<string, any>;
      assert.ok(ar.notification.body.includes("برو"));
      assert.ok(en.notification.body.includes("Pro"));
      assert.notEqual(ar.notification.title, en.notification.title);
      for (const m of [ar, en]) {
        assert.deepEqual(m.apns.headers, { "apns-push-type": "alert", "apns-priority": "10" });
        assert.deepEqual(
          [m.data.alertType, m.data.studentId, m.data.tripId, m.data.pickupPointId, m.data.referenceId],
          [alertType, "", "", "", "pay-1"]
        );
      }
    });
  }

  it("wallet payment (no plan): the text names the child in both languages", () => {
    for (const alertType of ["paymentApproved", "paymentRejected"] as const) {
      for (const language of ["ar", "en"] as const) {
        const m = buildPushMessage({ ...base, language, alertType, studentId: "s1", studentName: "Ahmed", planName: null, planNameAr: null }) as Record<string, any>;
        assert.match(m.notification.body, /Ahmed/);
        assert.doesNotMatch(m.notification.body, /subscription|اشتراك|null|undefined|  /);
        assert.equal(m.data.studentId, "s1");
      }
    }
  });

  it("paymentRejected tells the parent to open the app for the reason (the notification object has no text field)", () => {
    const en = buildPushMessage({ ...base, language: "en", alertType: "paymentRejected" }) as Record<string, any>;
    assert.match(en.notification.body, /rejected.*reason/i);
  });
});
