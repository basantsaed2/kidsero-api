import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decidePaymentMode, decidePaymentSecretsKey } from "../../src/config/payment-mode";

describe("payment configuration (contract v1.4)", () => {
  it("wallet verifier: verified in production, trusting only in development and test (never production)", () => {
    assert.equal(decidePaymentMode("production"), "verified");
    assert.equal(decidePaymentMode("development"), "trusting");
    assert.equal(decidePaymentMode("test"), "trusting");
  });

  it("PAYMENT_SECRETS_KEY: production refuses to start without it", () => {
    const d = decidePaymentSecretsKey("production", "");
    assert.equal(d.key, null);
    assert.match(d.error ?? "", /PAYMENT_SECRETS_KEY is required in production/);
  });

  it("PAYMENT_SECRETS_KEY: an invalid value (not 32 bytes of base64) is refused in every environment, without echoing it", () => {
    for (const nodeEnv of ["development", "test", "production"] as const) {
      for (const raw of ["short", randomBytes(16).toString("base64"), "not base64 !!!", randomBytes(33).toString("base64")]) {
        const d = decidePaymentSecretsKey(nodeEnv, raw);
        assert.equal(d.key, null, `${nodeEnv} ${raw}`);
        assert.ok(d.error);
        assert.ok(!d.error!.includes(raw), "the value is never part of the message");
      }
    }
  });

  it("a valid key is decoded to 32 bytes", () => {
    const raw = randomBytes(32);
    const d = decidePaymentSecretsKey("production", ` ${raw.toString("base64")} `);
    assert.equal(d.error, undefined);
    assert.ok(d.key!.equals(raw));
  });

  it("development without a key starts with a warning (secrets cannot be saved); tests get a random key", () => {
    const dev = decidePaymentSecretsKey("development", "");
    assert.equal(dev.key, null);
    assert.equal(dev.error, undefined);
    assert.match(dev.warning ?? "", /cannot be saved/);
    const t = decidePaymentSecretsKey("test", "");
    assert.equal(t.key?.length, 32);
  });
});
