import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPushMessage } from "../../../src/services/notifications/push-payload";

/** Contract v1.3 §9.8 push types: visible ar/en texts, no silent variant. */
describe("Push payload: absent, arrivedHome, transferRequest (v1.3)", () => {
  const base = {
    token: "tok",
    notificationId: "n1",
    studentId: "s1",
    studentName: "Ahmed",
    tripId: "run-1",
    pickupPointId: "p1",
    createdAt: new Date("2026-12-07T05:20:00Z"),
    childStopName: "Gate 3",
    childStopNameAr: "البوابة 3",
  };

  for (const alertType of ["absent", "arrivedHome", "braceletUsedByOther"] as const) {
    it(`${alertType} is a visible push in ar (default) and en`, () => {
      const ar = buildPushMessage({ ...base, language: null, alertType }) as Record<string, any>;
      const en = buildPushMessage({ ...base, language: "en", alertType }) as Record<string, any>;
      for (const m of [ar, en]) {
        assert.ok(m.notification.title && m.notification.body.includes("Ahmed"));
        assert.deepEqual(m.apns.headers, { "apns-push-type": "alert", "apns-priority": "10" });
        assert.equal(m.data.alertType, alertType);
        assert.equal(m.data.referenceId, "");
      }
      assert.notEqual(ar.notification.title, en.notification.title);
    });
  }

  it("transferRequest: visible, names the requesting organization, null trip fields are empty strings", () => {
    const input = {
      ...base,
      alertType: "transferRequest" as const,
      tripId: null,
      pickupPointId: null,
      referenceId: "tr1",
      childStopName: null,
      childStopNameAr: null,
      organizationName: "Nile School",
      organizationNameAr: "مدرسة النيل",
    };
    const en = buildPushMessage({ ...input, language: "en" }) as Record<string, any>;
    const ar = buildPushMessage({ ...input, language: "ar" }) as Record<string, any>;
    assert.match(en.notification.body, /Nile School/);
    assert.match(ar.notification.body, /مدرسة النيل/);
    assert.deepEqual(en.data, {
      notificationId: "n1",
      alertType: "transferRequest",
      studentId: "s1",
      tripId: "",
      pickupPointId: "",
      referenceId: "tr1",
      createdAt: "2026-12-07T05:20:00.000Z",
    });
    for (const v of Object.values(en.data)) assert.equal(typeof v, "string");
  });
});
