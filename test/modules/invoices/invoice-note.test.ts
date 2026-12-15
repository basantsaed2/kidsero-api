import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateInvoiceBodySchema } from "../../../src/modules/invoices/invoices.schema";

/** Contract v1.6 §18. The stored note is covered by phase10-dashboard-invoices.test.ts. */
describe("Invoice note body (contract v1.6 §18)", () => {
  it("no body, no note, null or blank → null; text is trimmed", () => {
    for (const body of [undefined, null, {}, { note: null }, { note: "   " }]) {
      assert.deepEqual(generateInvoiceBodySchema.parse(body), { note: null });
    }
    assert.deepEqual(generateInvoiceBodySchema.parse({ note: " Paid " }), { note: "Paid" });
  });

  it("1000 characters is the maximum; a non-string is refused", () => {
    assert.ok(generateInvoiceBodySchema.safeParse({ note: "a".repeat(1000) }).success);
    assert.equal(generateInvoiceBodySchema.safeParse({ note: "a".repeat(1001) }).success, false);
    assert.equal(generateInvoiceBodySchema.safeParse({ note: 5 }).success, false);
  });
});
