import { describe, it, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AppError } from "../../../src/core/errors/app-error";
import { decryptSecret, encryptSecret, setPaymentSecretsKeyForTests } from "../../../src/core/utils/secret-box";

describe("secret box (AES-256-GCM for payment method secrets)", () => {
  beforeEach(() => setPaymentSecretsKeyForTests(randomBytes(32)));
  afterEach(() => setPaymentSecretsKeyForTests(undefined));

  it("round-trips; a random IV per value: the same secret never encrypts to the same text", () => {
    const a = encryptSecret("sk_test_very_secret");
    const b = encryptSecret("sk_test_very_secret");
    assert.notEqual(a, b);
    assert.ok(!a.includes("very_secret"));
    assert.match(a, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.equal(decryptSecret(a), "sk_test_very_secret");
    assert.equal(decryptSecret(b), "sk_test_very_secret");
  });

  it("tampering or another key is detected (auth tag); the error never contains the value", () => {
    const blob = encryptSecret("hmac-secret-value");
    const parts = blob.split(".");
    const ct = Buffer.from(parts[3]!, "base64url");
    ct[0] = ct[0]! ^ 1;
    const tampered = [parts[0], parts[1], parts[2], ct.toString("base64url")].join(".");
    assert.throws(() => decryptSecret(tampered), (e: Error) => !e.message.includes("hmac-secret-value"));
    setPaymentSecretsKeyForTests(randomBytes(32));
    assert.throws(() => decryptSecret(blob), /could not be decrypted/);
  });

  it("no key configured → 503 (development without PAYMENT_SECRETS_KEY)", () => {
    setPaymentSecretsKeyForTests(null);
    assert.throws(() => encryptSecret("x"), (e: unknown) => e instanceof AppError && e.statusCode === 503);
  });
});
