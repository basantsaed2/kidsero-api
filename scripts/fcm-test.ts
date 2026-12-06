/**
 * Manual FCM check: sends ONE test push to the given device token with the
 * real credentials (FIREBASE_SERVICE_ACCOUNT_PATH / _JSON).
 *
 *   npm run fcm:test -- "<device token>"
 *
 * Respects FCM_DRY_RUN (validateOnly: nothing reaches the device) and
 * FCM_ENABLED=false. Never prints the credentials or the full token.
 */
import { env } from "../src/config/env";
import {
  createFirebaseMessagingClient,
  loadFirebaseCredentials,
  maskToken,
} from "../src/services/notifications/fcm-client";

async function main() {
  const token = process.argv[2]?.trim();
  if (!token) {
    console.error('Usage: npm run fcm:test -- "<device token>"');
    process.exit(1);
  }
  if (env.fcmEnabledSetting === false) {
    console.error("FCM_ENABLED=false: push is disabled, nothing sent.");
    process.exit(1);
  }

  const creds = loadFirebaseCredentials(env.FIREBASE_SERVICE_ACCOUNT_PATH, env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!creds.ok) {
    console.error(`Cannot send: ${creds.reason}.`);
    process.exit(1);
  }

  let client;
  try {
    client = await createFirebaseMessagingClient(creds.credentials);
  } catch {
    console.error("Cannot send: Firebase credentials were rejected.");
    process.exit(1);
  }

  const [result] = await client.sendEach(
    [
      {
        token,
        notification: { title: "Kidsero test", body: "Push notifications are working." },
        data: { test: "true", createdAt: new Date().toISOString() },
        android: { priority: "high", notification: { sound: "default" } },
        apns: { headers: { "apns-push-type": "alert" }, payload: { aps: { sound: "default" } } },
      },
    ],
    env.fcmDryRun
  );

  const target = `${maskToken(token)} (credentials from ${creds.source}${env.fcmDryRun ? ", dry run: validateOnly" : ""})`;
  if (result?.success) {
    console.log(`OK: test push ${env.fcmDryRun ? "validated" : "sent"} for ${target}`);
    process.exit(0);
  }
  console.error(`FAILED for ${target}: ${result?.errorCode ?? "unknown"}`);
  process.exit(1);
}

main().catch(() => {
  console.error("fcm:test failed unexpectedly (details hidden to avoid printing secrets).");
  process.exit(1);
});
