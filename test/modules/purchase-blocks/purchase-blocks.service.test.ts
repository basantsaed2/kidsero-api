import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { purchaseBlocksService } from "../../../src/modules/purchase-blocks/purchase-blocks.service";
import { createBlockSchema } from "../../../src/modules/purchase-blocks/purchase-blocks.schema";
import { parentCatalogService } from "../../../src/modules/catalog/parent-catalog.service";
import { FakeFinanceDb } from "../../helpers/fake-finance-db";
import { seedFinance } from "../../helpers/finance-seed";

/** Contract v1.3 §9.3 / §9.4: parent catalog view and purchase blocks. */
describe("Parent catalog and purchase blocks (contract v1.3 §9.3, §9.4)", () => {
  let db: FakeFinanceDb;

  beforeEach(() => {
    db = new FakeFinanceDb().install();
    seedFinance(db);
  });
  afterEach(() => db.uninstall());

  it("schema: exactly one of categoryId / productId", () => {
    assert.equal(createBlockSchema.safeParse({ studentId: "s1", categoryId: "c", productId: null }).success, true);
    assert.equal(createBlockSchema.safeParse({ studentId: "s1", productId: "p" }).success, true);
    assert.equal(createBlockSchema.safeParse({ studentId: "s1", categoryId: "c", productId: "p" }).success, false);
    assert.equal(createBlockSchema.safeParse({ studentId: "s1", categoryId: null, productId: null }).success, false);
  });

  it("create: category and product blocks; 409 duplicate; 404 for an unlinked child or another organization's item", async () => {
    const b = await purchaseBlocksService.create("par1", { studentId: "s1", categoryId: "cDrinks", productId: null });
    assert.deepEqual(b, {
      id: b.id,
      studentId: "s1",
      categoryId: "cDrinks",
      categoryName: "Drinks",
      categoryNameAr: "مشروبات",
      productId: null,
      productName: null,
      productNameAr: null,
    });
    const p = await purchaseBlocksService.create("par1", { studentId: "s1", productId: "pChips" });
    assert.equal(p.productName, "Chips");
    await assert.rejects(() => purchaseBlocksService.create("par1", { studentId: "s1", categoryId: "cDrinks" }), ConflictError);
    // Another parent of the same child keeps their own blocks.
    await purchaseBlocksService.create("par2", { studentId: "s1", categoryId: "cDrinks" });

    await assert.rejects(() => purchaseBlocksService.create("par1", { studentId: "s2", categoryId: "cDrinks" }), NotFoundError);
    await assert.rejects(() => purchaseBlocksService.create("par1", { studentId: "s1", productId: "pB" }), NotFoundError);
    await assert.rejects(() => purchaseBlocksService.create("par1", { studentId: "s1", categoryId: "cB" }), NotFoundError);
  });

  it("list / delete: this parent's blocks only; deleting another parent's block is 404", async () => {
    const mine = await purchaseBlocksService.create("par1", { studentId: "s1", productId: "pJuice" });
    const theirs = await purchaseBlocksService.create("par2", { studentId: "s1", productId: "pJuice" });
    assert.deepEqual((await purchaseBlocksService.list("par1", "s1")).map((b) => b.id), [mine.id]);
    await assert.rejects(() => purchaseBlocksService.remove("par1", theirs.id), NotFoundError);
    assert.deepEqual(await purchaseBlocksService.remove("par1", mine.id), {});
    await assert.rejects(() => purchaseBlocksService.remove("par1", mine.id), NotFoundError);
    await assert.rejects(() => purchaseBlocksService.list("par1", "s3"), NotFoundError);
  });

  it("departments: those of the children's current organizations", async () => {
    assert.deepEqual((await parentCatalogService.listDepartments("par1")).map((d) => d.id).sort(), ["dIn", "dOut"]);
    const [first] = await parentCatalogService.listDepartments("par4");
    assert.deepEqual(first, {
      id: "dB",
      name: "Nile Shop",
      nameAr: "متجر النيل",
      logo: null,
      organizationId: "oB",
      organizationName: "Nile School",
      organizationNameAr: "مدرسة النيل",
    });
    db.t("Student").find((s) => s.id === "s3")!.organizationId = null;
    assert.deepEqual(await parentCatalogService.listDepartments("par4"), []);
  });

  it("products: active products and active variations only; isBlocked from this parent's product or category block", async () => {
    await purchaseBlocksService.create("par1", { studentId: "s1", categoryId: "cSnacks" });
    const list = await parentCatalogService.listProducts("par1", "dIn", { studentId: "s1" });
    assert.deepEqual(list.map((p) => p.id).sort(), ["pChips", "pJuice"]);
    const juice = list.find((p) => p.id === "pJuice")!;
    assert.deepEqual(juice.variations.map((v) => v.id).sort(), ["vLarge", "vSmall"]);
    assert.equal(juice.isBlocked, false);
    const chips = list.find((p) => p.id === "pChips")!;
    assert.equal(chips.isBlocked, true);
    assert.equal(chips.variations[0]!.isBlocked, true);
    assert.equal(chips.variations[0]!.price, 7.25);
    // par2 has no block: same product not blocked for them.
    assert.equal((await parentCatalogService.listProducts("par2", "dIn", { studentId: "s1" })).find((p) => p.id === "pChips")!.isBlocked, false);
    // categoryId filter
    assert.deepEqual((await parentCatalogService.listProducts("par1", "dIn", { studentId: "s1", categoryId: "cDrinks" })).map((p) => p.id), ["pJuice"]);
  });

  it("products / categories: 404 when the child is not linked or the department is not in the child's organization", async () => {
    await assert.rejects(() => parentCatalogService.listProducts("par1", "dB", { studentId: "s1" }), NotFoundError);
    await assert.rejects(() => parentCatalogService.listProducts("par1", "dIn", { studentId: "s3" }), NotFoundError);
    await assert.rejects(() => parentCatalogService.listCategories("par1", "dB"), NotFoundError);
    assert.deepEqual((await parentCatalogService.listCategories("par1", "dIn")).map((c) => c.id).sort(), ["cDrinks", "cSnacks"]);
  });
});
