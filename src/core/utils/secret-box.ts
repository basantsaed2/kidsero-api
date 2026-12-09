import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../../config/env";
import { AppError } from "../errors/app-error";

/**
 * Encryption at rest for gateway secrets (contract v1.4 §11.3: secretKey, hmac).
 * AES-256-GCM, a random 12-byte IV per value, stored with its 16-byte auth tag:
 * "v1.<iv>.<tag>.<ciphertext>" (base64url). The key is PAYMENT_SECRETS_KEY.
 * Plain values only exist in memory for the call that needs them; they are
 * never returned, logged or put in errors.
 */

const VERSION = "v1";
const IV_BYTES = 12;

let keyOverride: Buffer | null | undefined;

function currentKey(): Buffer {
  const key = keyOverride === undefined ? env.paymentSecretsKey : keyOverride;
  if (!key) throw new AppError(503, "Payment secrets encryption is not configured");
  return key;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", currentKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

/** Throws a generic error (never the value) when the blob is malformed or was encrypted with another key. */
export function decryptSecret(blob: string): string {
  const parts = blob.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error("Stored secret has an unknown format");
  const [, iv, tag, ct] = parts as [string, string, string, string];
  try {
    const decipher = createDecipheriv("aes-256-gcm", currentKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new Error("Stored secret could not be decrypted");
  }
}

/** Tests only: use another key (undefined restores the env key). */
export function setPaymentSecretsKeyForTests(key: Buffer | null | undefined): void {
  keyOverride = key;
}
