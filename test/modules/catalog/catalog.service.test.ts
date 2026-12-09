import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { catalogService, SOLD_PRODUCT_MESSAGE, SOLD_VARIATION_MESSAGE } from "../../../src/modules/catalog/catalog.service";
import { createProductSchema, updateProductSchema } from "../../../src/modules/catalog/catalog.schema";
import { purchasesService } from "../../../src/modules/purchases/purchases.service";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { money, seedFinance } from "../../helpers/finance-seed";

/** Contract v1.3 §8.3 / §8.4: the financial app catalog, scoped with forDepartment. */
describe("Financial app catalog (contract v1.3 §8.3, §8.4)", () => {
  let db: FakeFinanceDb;
  const sell = (variationId: string, productId: string) =>
    purchasesService.pay({ panel: "financial", id: "dIn" }, "dIn", "oA", {
      studentCode: "STU-0001",
      items: [{ productId, variationId, quantity: 1 }],
    });

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
  });
  afterEach(() => db.uninstall());

  it("categories: CRUD within the department; another department's category is 404; delete 409 while used", async () => {
    const c = await catalogService.createCategory("dIn", { name: "Fruit", nameAr: "فاكهة" });
    assert.deepEqual(await catalogService.getCategory("dIn", c.id), { id: c.id, name: "Fruit", nameAr: "فاكهة" });
    assert.equal(db.t("ProductCategory").find((x) => x.id === c.id)!.departmentId, "dIn");
    assert.deepEqual(await catalogService.updateCategory("dIn", c.id, { nameAr: "فواكه" }), { id: c.id, name: "Fruit", nameAr: "فواكه" });

    await assert.rejects(() => catalogService.getCategory("dIn", "cB"), NotFoundError);
    await assert.rejects(() => catalogService.updateCategory("dIn", "cB", { name: "x" }), NotFoundError);
    await assert.rejects(() => catalogService.removeCategory("dIn", "cB"), NotFoundError);
    assert.equal(db.t("ProductCategory").find((x) => x.id === "cB")!.name, "Other");

    await assert.rejects(() => catalogService.removeCategory("dIn", "cDrinks"), ConflictError);
    assert.deepEqual(await catalogService.removeCategory("dIn", c.id), {});
    const list = await catalogService.listCategories("dIn", {});
    assert.deepEqual(list.items.map((x) => x.id).sort(), ["cDrinks", "cSnacks"]);
  });

  it("products: at least one variation; price > 0 with at most 2 decimals; category must be in this department", () => {
    const base = { name: "Tea", nameAr: "شاي", categoryId: "cDrinks", isActive: true };
    assert.equal(createProductSchema.safeParse({ ...base, variations: [] }).success, false);
    assert.equal(createProductSchema.safeParse({ ...base, variations: [{ name: "a", nameAr: "ا", price: 0, isActive: true }] }).success, false);
    assert.equal(createProductSchema.safeParse({ ...base, variations: [{ name: "a", nameAr: "ا", price: 1.005, isActive: true }] }).success, false);
    assert.equal(createProductSchema.safeParse({ ...base, variations: [{ name: "a", nameAr: "ا", price: 1.05, isActive: true }] }).success, true);
  });

  it("products: create with variations; filters; another department's product is 404", async () => {
    await assert.rejects(
      () => catalogService.createProduct("dIn", { name: "T", nameAr: "ت", categoryId: "cB", isActive: true, variations: [{ name: "a", nameAr: "ا", price: 1, isActive: true }] }),
      BadRequestError
    );
    const p = await catalogService.createProduct("dIn", {
      name: "Tea",
      nameAr: "شاي",
      categoryId: "cDrinks",
      isActive: true,
      variations: [
        { name: "Cup", nameAr: "كوب", price: 5.5, isActive: true },
        { name: "Pot", nameAr: "براد", price: 20, isActive: false },
      ],
    });
    assert.equal(p.categoryName, "Drinks");
    assert.deepEqual(p.variations.map((v) => [v.name, v.price, v.isActive]).sort(), [["Cup", 5.5, true], ["Pot", 20, false]]);
    assert.ok(p.variations.every((v) => v.id));

    const active = await catalogService.listProducts("dIn", { isActive: false });
    assert.deepEqual(active.items.map((x) => x.id), ["pOff"]);
    const drinks = await catalogService.listProducts("dIn", { categoryId: "cDrinks" });
    assert.deepEqual(drinks.items.map((x) => x.id).sort(), [p.id, "pJuice"].sort());
    await assert.rejects(() => catalogService.getProduct("dIn", "pB"), NotFoundError);
    await assert.rejects(() => catalogService.updateProduct("dIn", "pB", { name: "x" }), NotFoundError);
    await assert.rejects(() => catalogService.removeProduct("dIn", "pB"), NotFoundError);
  });

  it("PUT variations: with id → updated, without id → created, omitted → deleted; a foreign id → 400", async () => {
    const out = await catalogService.updateProduct(
      "dIn",
      "pJuice",
      updateProductSchema.parse({
        variations: [
          { id: "vSmall", name: "Small", nameAr: "صغير", price: 11, isActive: true },
          { name: "XL", nameAr: "كبير جدا", price: 19.99, isActive: true },
        ],
      })
    );
    assert.deepEqual(out.variations.map((v) => [v.name, v.price]).sort(), [["Small", 11], ["XL", 19.99]].sort());
    assert.equal(db.t("ProductVariation").some((v) => v.id === "vLarge" || v.id === "vOff"), false);

    await assert.rejects(
      () => catalogService.updateProduct("dIn", "pJuice", { variations: [{ id: "vChips", name: "x", nameAr: "x", price: 1, isActive: true }] }),
      BadRequestError
    );
  });

  it("a sold variation or product is never deleted (409, set isActive false instead) and the PUT changes nothing", async () => {
    await sell("vLarge", "pJuice");
    await assert.rejects(
      () => catalogService.updateProduct("dIn", "pJuice", {
        name: "Renamed",
        variations: [{ id: "vSmall", name: "Small", nameAr: "صغير", price: 10.1, isActive: true }],
      }),
      (e: unknown) => e instanceof ConflictError && e.message === SOLD_VARIATION_MESSAGE
    );
    assert.equal(db.t("Product").find((p) => p.id === "pJuice")!.name, "Juice");
    assert.ok(db.t("ProductVariation").some((v) => v.id === "vLarge"));

    // Deactivating is the way out; the purchase keeps its snapshot price.
    const out = await catalogService.updateProduct("dIn", "pJuice", {
      variations: [
        { id: "vSmall", name: "Small", nameAr: "صغير", price: 10.1, isActive: true },
        { id: "vLarge", name: "Large", nameAr: "كبير", price: 16, isActive: false },
        { id: "vOff", name: "Old size", nameAr: "حجم قديم", price: 5, isActive: false },
      ],
    });
    assert.equal(out.variations.find((v) => v.id === "vLarge")!.isActive, false);
    assert.equal(money(db.t("PurchaseItem")[0]!.unitPrice), "15.00");

    await assert.rejects(
      () => catalogService.removeProduct("dIn", "pJuice"),
      (e: unknown) => e instanceof ConflictError && e.message === SOLD_PRODUCT_MESSAGE
    );
    // A product never sold can be deleted with its variations.
    assert.deepEqual(await catalogService.removeProduct("dIn", "pOff"), {});
    assert.equal(db.t("ProductVariation").some((v) => v.productId === "pOff"), false);
  });
});
