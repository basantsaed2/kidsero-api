/**
 * Thin Firebase Cloud Messaging wrapper (extension, not in contract v2).
 *
 * SECURITY: credentials are read here and handed to firebase-admin only.
 * Nothing in this file logs, returns or stringifies the service account,
 * the private key or a full device token.
 */
import fs from "node:fs";
import path from "node:path";
import type { Message } from "firebase-admin/messaging";

/** Result of one message, aligned with the input array. */
export interface PushSendResult {
  success: boolean;
  /** firebase-admin error code, e.g. "messaging/registration-token-not-registered". */
  errorCode?: string;
  errorMessage?: string;
}

/** What the dispatcher needs from FCM. Tests inject a fake. */
export interface PushMessagingClient {
  sendEach(messages: Message[], dryRun: boolean): Promise<PushSendResult[]>;
}

/** Last 6 characters only — never log a full token. */
export function maskToken(token: string): string {
  return `…${token.slice(-6)}`;
}

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

export type CredentialsResult =
  | { ok: true; credentials: ServiceAccount; source: "file" | "env" }
  | { ok: false; reason: string };

function isServiceAccount(v: unknown): v is ServiceAccount {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.project_id === "string" &&
    typeof o.client_email === "string" &&
    typeof o.private_key === "string"
  );
}

function parseJsonOrBase64(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  return JSON.parse(Buffer.from(trimmed, "base64").toString("utf8"));
}

/**
 * Loads the service account: the file at `filePath` wins when it exists,
 * otherwise `jsonEnv` (raw JSON or base64). Error reasons never contain secrets.
 */
export function loadFirebaseCredentials(filePath: string, jsonEnv: string): CredentialsResult {
  const resolved = filePath ? path.resolve(process.cwd(), filePath) : "";
  if (resolved && fs.existsSync(resolved)) {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(resolved, "utf8"));
      if (!isServiceAccount(parsed)) {
        return { ok: false, reason: "service account file is missing required fields" };
      }
      return { ok: true, credentials: parsed, source: "file" };
    } catch {
      return { ok: false, reason: "service account file is not valid JSON" };
    }
  }
  if (jsonEnv && jsonEnv.trim()) {
    try {
      const parsed = parseJsonOrBase64(jsonEnv);
      if (!isServiceAccount(parsed)) {
        return { ok: false, reason: "FIREBASE_SERVICE_ACCOUNT_JSON is missing required fields" };
      }
      return { ok: true, credentials: parsed, source: "env" };
    } catch {
      return { ok: false, reason: "FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64" };
    }
  }
  return { ok: false, reason: "no Firebase service account configured" };
}

/** Creates the real FCM client. Throws a generic error (no secrets) on failure. */
export async function createFirebaseMessagingClient(
  credentials: ServiceAccount
): Promise<PushMessagingClient> {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const { getMessaging } = await import("firebase-admin/messaging");

  const APP_NAME = "kidsero-push";
  let app = getApps().find((a) => a.name === APP_NAME);
  if (!app) {
    try {
      app = initializeApp(
        {
          credential: cert({
            projectId: credentials.project_id,
            clientEmail: credentials.client_email,
            privateKey: credentials.private_key,
          }),
        },
        APP_NAME
      );
    } catch {
      throw new Error("Firebase credentials were rejected");
    }
  }
  const messaging = getMessaging(app);

  return {
    async sendEach(messages, dryRun) {
      const res = await messaging.sendEach(messages, dryRun);
      return res.responses.map((r) =>
        r.success
          ? { success: true }
          : {
              success: false,
              errorCode: r.error?.code ?? "unknown",
              errorMessage: r.error?.message ?? "",
            }
      );
    },
  };
}
