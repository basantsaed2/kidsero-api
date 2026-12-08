import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { createDepartmentScope } from "../../src/prisma/department-scope";

/** forDepartment(id): every scoped query carries departmentId; a foreign row is not found. */
describe("forDepartment scope", () => {
  const calls: Array<[string, string, unknown]> = [];
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, op: string) => async (args: unknown) => {
          calls.push([name, op, args]);
          if (op === "findUnique") return { id: "x", departmentId: "other" };
          return null;
        },
      }
    );
  const base = { product: model("product"), payout: model("payout"), productCategory: model("productCategory") } as unknown as PrismaClient;
  const db = createDepartmentScope(base, "d1");

  it("adds departmentId to where, create data and updateMany (where only)", async () => {
    await db.product.findMany({ where: { isActive: true } });
    await db.payout.create({ data: { amount: 1 } as never });
    await db.productCategory.updateMany({ where: { id: "c" }, data: { name: "n", departmentId: "evil" } as never });
    assert.deepEqual(calls[0], ["product", "findMany", { where: { isActive: true, departmentId: "d1" } }]);
    assert.deepEqual(calls[1], ["payout", "create", { data: { amount: 1, departmentId: "d1" } }]);
    assert.deepEqual(calls[2], ["productCategory", "updateMany", { where: { id: "c", departmentId: "d1" }, data: { name: "n" } }]);
  });

  it("findUnique of another department's row returns null", async () => {
    assert.equal(await db.product.findUnique({ where: { id: "x" } }), null);
  });
});
