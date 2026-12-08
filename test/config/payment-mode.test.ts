import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decidePaymentMode, PaymobSettings } from "../../src/config/payment-mode";

const full: PaymobSettings = {
  baseUrl: "https://accept.paymob.com",
  checkoutUrl: "https://eg.checkout.paymob.com/",
  secretKey: "sk",
  publicKey: "pk",
  apiKey: "ak",
  hmacSecret: "hs",
  integrationIds: [123],
  notificationUrl: "https://api.example.test/api/payments/paymob/processed",
  redirectionUrl: "https://app.example.test/paid",
};
const empty: PaymobSettings = { ...full, secretKey: "", publicKey: "", apiKey: "", hmacSecret: "", integrationIds: [], notificationUrl: "", redirectionUrl: "" };

describe("payment mode and the production guard", () => {
  it("fully configured Paymob → paymob mode in every environment", () => {
    for (const nodeEnv of ["development", "test", "production"] as const) {
      assert.equal(decidePaymentMode({ nodeEnv, paymobEnabled: undefined, paymob: full, allowUnverified: false }).mode, "paymob");
    }
  });

  it("not configured in development/test → trusting verifier with a warning", () => {
    const d = decidePaymentMode({ nodeEnv: "development", paymobEnabled: undefined, paymob: empty, allowUnverified: false });
    assert.equal(d.mode, "trusting");
    assert.ok(d.warning);
  });

  it("production without Paymob refuses to start", () => {
    const d = decidePaymentMode({ nodeEnv: "production", paymobEnabled: undefined, paymob: empty, allowUnverified: false });
    assert.equal(d.mode, null);
    assert.match(d.error ?? "", /ALLOW_UNVERIFIED_PAYMENTS/);
  });

  it("production with PAYMOB_ENABLED=false and no override refuses to start", () => {
    const d = decidePaymentMode({ nodeEnv: "production", paymobEnabled: false, paymob: full, allowUnverified: false });
    assert.equal(d.mode, null);
  });

  it("production with ALLOW_UNVERIFIED_PAYMENTS=true runs trusting with a loud warning", () => {
    const d = decidePaymentMode({ nodeEnv: "production", paymobEnabled: undefined, paymob: empty, allowUnverified: true });
    assert.equal(d.mode, "trusting");
    assert.match(d.warning ?? "", /UNVERIFIED/);
  });

  it("PAYMOB_ENABLED=true with a missing key refuses to start and names it (never the values)", () => {
    const d = decidePaymentMode({ nodeEnv: "development", paymobEnabled: true, paymob: { ...full, hmacSecret: "" }, allowUnverified: true });
    assert.equal(d.mode, null);
    assert.deepEqual(d.missing, ["PAYMOB_HMAC_SECRET"]);
    assert.ok(!(d.error ?? "").includes("sk"));
  });
});
