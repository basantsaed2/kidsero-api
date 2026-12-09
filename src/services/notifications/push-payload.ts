/**
 * Builds one FCM message per push delivery (extension, not in contract v2).
 *
 * - data (strings only): notificationId, alertType, studentId, tripId (the
 *   trip_run id, as in the parent app), pickupPointId, referenceId, createdAt.
 *   A null value is sent as "" (transfer: tripId and pickupPointId; trip
 *   types: referenceId).
 * - driverComing / arrived / absent / arrivedHome / transferRequest /
 *   paymentApproved / paymentRejected (extension; studentId "", referenceId =
 *   the payment id): VISIBLE
 *   (title/body, default sound, Android high priority, APNs sound default).
 * - stopUpdated: DATA-ONLY silent update (Android high priority, APNs
 *   content-available 1, apns-push-type background, apns-priority 5).
 */
import type { ParentAlertType } from "@prisma/client";
import type { Message } from "firebase-admin/messaging";
import { DEFAULT_PUSH_LANGUAGE, PUSH_MESSAGES, PushLanguage } from "../../config/push-messages";

export interface PushPayloadInput {
  token: string;
  language: PushLanguage | null | undefined;
  notificationId: string;
  alertType: ParentAlertType;
  /** Null for a payment notification. */
  studentId: string | null;
  studentName: string | null;
  /** trip_run id; null for a transfer. */
  tripId: string | null;
  pickupPointId: string | null;
  /** Transfer request id for transferRequest. */
  referenceId?: string | null;
  createdAt: Date;
  /** The child's own stop, used in the visible text. */
  childStopName: string | null;
  childStopNameAr: string | null;
  /** Requesting organization of a transfer. */
  organizationName?: string | null;
  organizationNameAr?: string | null;
  /** Paid plan of a payment notification. */
  planName?: string | null;
  planNameAr?: string | null;
}

function localized(language: PushLanguage, en: string | null | undefined, ar: string | null | undefined) {
  return (language === "ar" ? ar || en : en) ?? "";
}

export function buildPushMessage(input: PushPayloadInput): Message {
  const data: Record<string, string> = {
    notificationId: input.notificationId,
    alertType: input.alertType,
    studentId: input.studentId ?? "",
    tripId: input.tripId ?? "",
    pickupPointId: input.pickupPointId ?? "",
    referenceId: input.referenceId ?? "",
    createdAt: input.createdAt.toISOString(),
  };

  if (input.alertType === "stopUpdated") {
    return {
      token: input.token,
      data,
      android: { priority: "high" },
      apns: {
        headers: { "apns-push-type": "background", "apns-priority": "5" },
        payload: { aps: { contentAvailable: true } },
      },
    };
  }

  const language: PushLanguage = input.language ?? DEFAULT_PUSH_LANGUAGE;
  const ctx = {
    child: input.studentName ?? "",
    stop: localized(language, input.childStopName, input.childStopNameAr),
    organization: localized(language, input.organizationName, input.organizationNameAr),
    plan: localized(language, input.planName, input.planNameAr),
  };
  const text = PUSH_MESSAGES[language][input.alertType];

  return {
    token: input.token,
    data,
    notification: { title: text.title(ctx), body: text.body(ctx) },
    android: { priority: "high", notification: { sound: "default" } },
    apns: {
      headers: { "apns-push-type": "alert", "apns-priority": "10" },
      payload: { aps: { sound: "default" } },
    },
  };
}
