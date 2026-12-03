/**
 * Builds one FCM message per push delivery (extension, not in contract v2).
 *
 * - data (strings only): notificationId, alertType, studentId, tripId (the
 *   trip_run id, as in the parent app), pickupPointId, createdAt.
 * - driverComing / arrived: VISIBLE (title/body, default sound, Android high
 *   priority, APNs sound default).
 * - stopUpdated: DATA-ONLY silent update (Android high priority, APNs
 *   content-available 1, apns-push-type background, apns-priority 5).
 */
import type { Message } from "firebase-admin/messaging";
import { DEFAULT_PUSH_LANGUAGE, PUSH_MESSAGES, PushLanguage } from "../../config/push-messages";

export interface PushPayloadInput {
  token: string;
  language: PushLanguage | null | undefined;
  notificationId: string;
  alertType: "driverComing" | "arrived" | "stopUpdated";
  studentId: string;
  studentName: string;
  /** trip_run id */
  tripId: string;
  pickupPointId: string;
  createdAt: Date;
  /** The child's own stop, used in the visible text. */
  childStopName: string;
  childStopNameAr: string | null;
}

export function buildPushMessage(input: PushPayloadInput): Message {
  const data: Record<string, string> = {
    notificationId: input.notificationId,
    alertType: input.alertType,
    studentId: input.studentId,
    tripId: input.tripId,
    pickupPointId: input.pickupPointId,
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
  const stop =
    language === "ar" ? input.childStopNameAr || input.childStopName : input.childStopName;
  const text = PUSH_MESSAGES[language][input.alertType];

  return {
    token: input.token,
    data,
    notification: {
      title: text.title(input.studentName),
      body: text.body(input.studentName, stop),
    },
    android: { priority: "high", notification: { sound: "default" } },
    apns: {
      headers: { "apns-push-type": "alert", "apns-priority": "10" },
      payload: { aps: { sound: "default" } },
    },
  };
}
