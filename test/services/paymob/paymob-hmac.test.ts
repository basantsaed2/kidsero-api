import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import {
  computePaymobProcessedHmac,
  paymobProcessedHmacString,
  PAYMOB_PROCESSED_HMAC_FIELDS,
  verifyPaymobProcessedHmac,
} from "../../../src/services/paymob/paymob-hmac";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../fixtures/paymob/processed-callback.sample.json"), "utf8")
) as { obj: Record<string, unknown>; _documentedConcatenatedString: string; _documentedSampleHmac: string };

const SECRET = "test-hmac-secret";

describe("Paymob Processed callback HMAC (official docs sample)", () => {
  it("uses the 20 documented keys in the documented order", () => {
    assert.equal(PAYMOB_PROCESSED_HMAC_FIELDS.length, 20);
    assert.equal(PAYMOB_PROCESSED_HMAC_FIELDS[0], "amount_cents");
    assert.equal(PAYMOB_PROCESSED_HMAC_FIELDS[13], "order.id");
    assert.equal(PAYMOB_PROCESSED_HMAC_FIELDS[19], "success");
  });

  it("builds exactly the concatenated string shown in the docs for the sample callback", () => {
    assert.equal(paymobProcessedHmacString(fixture.obj), fixture._documentedConcatenatedString);
  });

  it("documented sample hmac is a SHA-512 hex digest (128 chars)", () => {
    assert.match(fixture._documentedSampleHmac, /^[0-9a-f]{128}$/);
  });

  it("HMAC-SHA512 of the string with the secret is accepted", () => {
    const expected = createHmac("sha512", SECRET).update(fixture._documentedConcatenatedString).digest("hex");
    assert.equal(computePaymobProcessedHmac(fixture.obj, SECRET), expected);
    assert.equal(verifyPaymobProcessedHmac(fixture.obj, expected, SECRET), true);
    assert.equal(verifyPaymobProcessedHmac(fixture.obj, expected.toUpperCase(), SECRET), true);
  });

  it("rejects a tampered amount, a wrong secret, a missing or malformed hmac", () => {
    const good = computePaymobProcessedHmac(fixture.obj, SECRET);
    const tampered = { ...fixture.obj, amount_cents: 1 };
    assert.equal(verifyPaymobProcessedHmac(tampered, good, SECRET), false);
    assert.equal(verifyPaymobProcessedHmac(fixture.obj, good, "other-secret"), false);
    assert.equal(verifyPaymobProcessedHmac(fixture.obj, undefined, SECRET), false);
    assert.equal(verifyPaymobProcessedHmac(fixture.obj, "abc", SECRET), false);
    assert.equal(verifyPaymobProcessedHmac(fixture.obj, good, ""), false);
    // Changing a nested key covered by the HMAC (order.id) is detected too.
    const otherOrder = { ...fixture.obj, order: { ...(fixture.obj.order as object), id: 1 } };
    assert.equal(verifyPaymobProcessedHmac(otherOrder, good, SECRET), false);
  });
});
