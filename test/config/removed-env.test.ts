import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * Every Paymob setting lives on the payment method (database). These
 * environment variables were removed and must not come back.
 */
const REMOVED = [
  "PAYMOB_API_KEY",
  "PAYMOB_BASE_URL",
  "PAYMOB_REDIRECTION_URL",
  "PAYMOB_CHECKOUT_URL",
  "PAYMOB_SECRET_KEY",
  "PAYMOB_PUBLIC_KEY",
  "PAYMOB_HMAC_SECRET",
  "PAYMOB_INTEGRATION_IDS",
  "PAYMOB_NOTIFICATION_URL",
  "PAYMOB_ENABLED",
  "ALLOW_UNVERIFIED_PAYMENTS",
];

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.(ts|js)$/.test(e.name) ? [p] : [];
  });
}

describe("removed payment environment variables", () => {
  const root = path.resolve(__dirname, "../..");

  it("no file in src/ or scripts/ reads them (as env names or process.env keys)", () => {
    const hits: string[] = [];
    for (const f of [...files(path.join(root, "src")), ...files(path.join(root, "scripts"))]) {
      const text = fs.readFileSync(f, "utf8");
      for (const name of REMOVED) {
        if (new RegExp(`\\b${name}\\b`).test(text)) hits.push(`${path.relative(root, f)}: ${name}`);
      }
    }
    assert.deepEqual(hits, []);
  });

  it(".env.example lists only PAYMENT_SECRETS_KEY for payments", () => {
    const example = fs.readFileSync(path.join(root, ".env.example"), "utf8");
    assert.deepEqual(example.match(/^(PAYMOB_\w+|PAYMENT_\w+|ALLOW_UNVERIFIED_PAYMENTS)=/gm), ["PAYMENT_SECRETS_KEY="]);
  });
});
