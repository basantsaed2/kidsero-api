import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isMoneyValue, moneyToNumber, positiveMoneySchema, sameMoney, toCents, toDecimal } from "../../../src/core/utils/money";

describe("money helpers (contract v1.3 §0.10)", () => {
  it("accepts at most 2 decimals and rejects float artefacts", () => {
    for (const ok of [0, 1, 10.5, 99.99, 9999999999.99]) assert.equal(isMoneyValue(ok), true, String(ok));
    for (const bad of [-1, 1.234, 0.1 + 0.2, Number.NaN, Infinity, 1e-7, 12345678901]) {
      assert.equal(isMoneyValue(bad), false, String(bad));
    }
  });

  it("positiveMoneySchema requires > 0", () => {
    const s = positiveMoneySchema("Price");
    assert.equal(s.safeParse(0).success, false);
    assert.equal(s.safeParse(0.01).success, true);
    assert.equal(s.safeParse("10").success, false);
  });

  it("toCents is exact (no float rounding)", () => {
    assert.equal(toCents(toDecimal(0.29)), 29); // 0.29 * 100 = 28.999999999999996 with floats
    assert.equal(toCents(toDecimal(100)), 10000);
    assert.equal(toCents("1234567.89"), 123456789);
    assert.throws(() => toCents("1.234"));
  });

  it("moneyToNumber and sameMoney", () => {
    assert.equal(moneyToNumber(toDecimal("100.10")), 100.1);
    assert.equal(sameMoney("100.00", 100), true);
    assert.equal(sameMoney("100.01", 100), false);
  });
});
