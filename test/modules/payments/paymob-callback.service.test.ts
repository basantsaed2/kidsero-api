import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { env } from "../../../src/config/env";
import { handlePaymobProcessedCallback } from "../../../src/modules/payments/paymob-callback.service";
import { computePaymobProcessedHmac } from "../../../src/services/paymob/paymob-hmac";
import { PaymobClient, PaymobTransaction, setPaymobClient } from "../../../src/services/paymob/paymob-client";
import { FakeMoneyDb } from "../../helpers/fake-money-db";

const SECRET = "callback-test-secret";
const sample = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../fixtures/paymob/processed-callback.sample.json"), "utf8")
) as { obj: Record<string, unknown> };

/** The official sample, pointed at our payment through order.merchant_order_id (= special_reference). */
function callbackObj(overrides: Record<string, unknown> = {}, paymentId = "pay-1") {
  const order = { ...(sample.obj.order as Record<string, unknown>), merchant_order_id: paymentId };
  return { ...sample.obj, order, ...overrides };
}

function signed(obj: Record<string, unknown>) {
  return { hmac: computePaymobProcessedHmac(obj, SECRET), body: { type: "TRANSACTION", obj } };
}

describe("Paymob Transaction Processed callback", () => {
  let db: FakeMoneyDb;
  const saved = { mode: env.paymentMode, secret: env.paymob.hmacSecret };
  let inquiry: (id: string) => Promise<PaymobTransaction>;
  let inquiryCalls = 0;

  beforeEach(() => {
    db = new FakeMoneyDb().install();
    (env as { paymentMode: string }).paymentMode = "paymob";
    env.paymob.hmacSecret = SECRET;
    inquiryCalls = 0;
    inquiry = async (id) => ({ ...(callbackObj() as unknown as PaymobTransaction), id });
    const fake: PaymobClient = {
      createIntention: async () => {
        throw new Error("not used");
      },
      getTransaction: async (id) => {
        inquiryCalls++;
        return inquiry(id);
      },
    };
    setPaymobClient(fake);
    // EGP 1000.00 = 100000 cents, as in the docs sample.
    db.payments.set("pay-1", {
      id: "pay-1",
      parentId: "par-1",
      purpose: "subscription",
      parentPlanId: "pp1",
      studentId: null,
      amount: new Prisma.Decimal("1000.00"),
      currency: "EGP",
      status: "pending",
      paymobTransactionId: null,
      paymobOrderId: "217503754",
      claimedAt: null,
      claimedRef: null,
    });
  });

  afterEach(() => {
    db.restore();
    setPaymobClient(null);
    (env as { paymentMode: string }).paymentMode = saved.mode;
    env.paymob.hmacSecret = saved.secret;
  });

  it("valid HMAC + success + matching amount + confirmed by inquiry → paid", async () => {
    const r = await handlePaymobProcessedCallback(signed(callbackObj()));
    assert.equal(r.status, 200);
    assert.equal(r.data.outcome, "paid");
    const p = db.payments.get("pay-1")!;
    assert.equal(p.status, "paid");
    assert.equal(p.paymobTransactionId, "192036465");
    assert.ok(p.paidAt instanceof Date);
    assert.equal(inquiryCalls, 1);
  });

  it("invalid HMAC → 401 and nothing changes", async () => {
    const { body } = signed(callbackObj());
    const r = await handlePaymobProcessedCallback({ hmac: "0".repeat(128), body });
    assert.equal(r.status, 401);
    assert.equal(db.payments.get("pay-1")!.status, "pending");
    assert.equal(inquiryCalls, 0);
    const r2 = await handlePaymobProcessedCallback({ hmac: undefined, body });
    assert.equal(r2.status, 401);
  });

  it("a body changed after signing (amount) fails the HMAC", async () => {
    const s = signed(callbackObj());
    (s.body.obj as Record<string, unknown>).amount_cents = 1;
    assert.equal((await handlePaymobProcessedCallback(s)).status, 401);
  });

  it("duplicate callback is a no-op returning 200", async () => {
    await handlePaymobProcessedCallback(signed(callbackObj()));
    const r = await handlePaymobProcessedCallback(signed(callbackObj()));
    assert.equal(r.status, 200);
    assert.equal(r.data.outcome, "duplicate");
    assert.equal(inquiryCalls, 1);
  });

  it("amount mismatch → payment failed, warning, no inquiry", async () => {
    const r = await handlePaymobProcessedCallback(signed(callbackObj({ amount_cents: 99999 })));
    assert.equal(r.status, 200);
    assert.equal(r.data.outcome, "mismatch");
    assert.equal(db.payments.get("pay-1")!.status, "failed");
    assert.equal(inquiryCalls, 0);
  });

  it("currency mismatch → payment failed", async () => {
    await handlePaymobProcessedCallback(signed(callbackObj({ currency: "USD" })));
    assert.equal(db.payments.get("pay-1")!.status, "failed");
  });

  it("declined or pending transactions change nothing", async () => {
    for (const o of [{ success: false }, { pending: true }]) {
      const r = await handlePaymobProcessedCallback(signed(callbackObj(o)));
      assert.equal(r.status, 200);
      assert.equal(db.payments.get("pay-1")!.status, "pending");
    }
  });

  it("not confirmed by the inquiry API → stays pending", async () => {
    inquiry = async (id) => ({ ...(callbackObj() as unknown as PaymobTransaction), id, success: false });
    const r = await handlePaymobProcessedCallback(signed(callbackObj()));
    assert.equal(r.data.outcome, "not confirmed");
    assert.equal(db.payments.get("pay-1")!.status, "pending");
  });

  it("inquiry unavailable → 503 so Paymob can retry, nothing changes", async () => {
    inquiry = async () => {
      throw new Error("network");
    };
    const r = await handlePaymobProcessedCallback(signed(callbackObj()));
    assert.equal(r.status, 503);
    assert.equal(db.payments.get("pay-1")!.status, "pending");
  });

  it("refund after a claim → refunded and only logged (no reversal)", async () => {
    const p = db.payments.get("pay-1")!;
    db.payments.set("pay-1", { ...p, status: "paid", paymobTransactionId: "192036465", claimedAt: new Date(), claimedRef: "sub-1" });
    const r = await handlePaymobProcessedCallback(signed(callbackObj({ id: 999, is_refund: true, has_parent_transaction: true })));
    assert.equal(r.data.outcome, "refunded");
    const after = db.payments.get("pay-1")!;
    assert.equal(after.status, "refunded");
    assert.equal(after.claimedRef, "sub-1");
  });

  it("void marks a pending payment refunded", async () => {
    await handlePaymobProcessedCallback(signed(callbackObj({ is_voided: true })));
    assert.equal(db.payments.get("pay-1")!.status, "refunded");
  });

  it("falls back to the Paymob order id when merchant_order_id is missing; unknown payment → 200", async () => {
    const obj = callbackObj();
    (obj.order as Record<string, unknown>).merchant_order_id = null;
    assert.equal((await handlePaymobProcessedCallback(signed(obj))).data.outcome, "paid");
    const unknown = callbackObj({}, "nope");
    (unknown.order as Record<string, unknown>).id = 1;
    const r = await handlePaymobProcessedCallback(signed(unknown));
    assert.equal(r.status, 200);
    assert.equal(r.data.outcome, "unknown payment");
  });

  it("non-TRANSACTION callbacks are ignored; disabled payments → 503", async () => {
    assert.equal((await handlePaymobProcessedCallback({ hmac: "x", body: { type: "TOKEN", obj: {} } })).data.outcome, "ignored");
    (env as { paymentMode: string }).paymentMode = "trusting";
    assert.equal((await handlePaymobProcessedCallback(signed(callbackObj()))).status, 503);
  });
});
