import { ProductCategory } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { catalogRepository, ProductWithDetails } from "./catalog.repository";
import {
  CreateCategoryInput,
  CreateProductInput,
  ProductListQuery,
  UpdateCategoryInput,
  UpdateProductInput,
} from "./catalog.schema";

export const SOLD_VARIATION_MESSAGE = "A sold variation cannot be deleted; set isActive to false instead";
export const SOLD_PRODUCT_MESSAGE = "A sold product cannot be deleted; set isActive to false instead";

export function formatCategory(c: Pick<ProductCategory, "id" | "name" | "nameAr">) {
  return { id: c.id, name: c.name, nameAr: c.nameAr };
}

/** Contract v1.3 §8.4 product object. */
export function formatProduct(p: ProductWithDetails) {
  return {
    id: p.id,
    name: p.name,
    nameAr: p.nameAr,
    categoryId: p.categoryId,
    categoryName: p.category.name,
    categoryNameAr: p.category.nameAr,
    isActive: p.isActive,
    image: fileStorage.getPublicUrl(p.image),
    variations: p.variations.map((v) => ({
      id: v.id,
      name: v.name,
      nameAr: v.nameAr,
      price: moneyToNumber(v.price),
      isActive: v.isActive,
    })),
    createdAt: p.createdAt,
  };
}

async function assertCategory(departmentId: string, categoryId: string) {
  if (!(await catalogRepository.findCategory(departmentId, categoryId))) {
    throw new BadRequestError("Validation failed", [{ field: "categoryId", message: "Category not found" }]);
  }
}

const variationData = (v: { name: string; nameAr: string; price: number; isActive: boolean }) => ({
  name: v.name,
  nameAr: v.nameAr,
  price: toDecimal(v.price),
  isActive: v.isActive,
});

/** Financial app catalog: /api/financial/categories and /api/financial/products. */
export const catalogService = {
  // ── categories (§8.3) ─────────────────────────────────────────────────────
  async listCategories(departmentId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await catalogRepository.listCategories(departmentId, { skip, take: limit, search });
    return buildPaginatedResult(items.map(formatCategory), total, page, limit);
  },

  async getCategory(departmentId: string, id: string) {
    const c = await catalogRepository.findCategory(departmentId, id);
    if (!c) throw new NotFoundError("Category not found");
    return formatCategory(c);
  },

  async createCategory(departmentId: string, input: CreateCategoryInput) {
    return formatCategory(await catalogRepository.createCategory(departmentId, input));
  },

  async updateCategory(departmentId: string, id: string, input: UpdateCategoryInput) {
    const res = await catalogRepository.updateCategory(departmentId, id, input);
    if (res.count !== 1) throw new NotFoundError("Category not found");
    return catalogService.getCategory(departmentId, id);
  },

  /** 409 while any product still uses the category. */
  async removeCategory(departmentId: string, id: string) {
    if (!(await catalogRepository.findCategory(departmentId, id))) throw new NotFoundError("Category not found");
    if ((await catalogRepository.countProductsInCategory(departmentId, id)) > 0) {
      throw new ConflictError("Category is used by products and cannot be deleted");
    }
    const res = await catalogRepository.deleteCategoryIfUnused(departmentId, id);
    if (res.count !== 1) throw new ConflictError("Category is used by products and cannot be deleted");
    return {};
  },

  // ── products (§8.4) ───────────────────────────────────────────────────────
  async listProducts(departmentId: string, query: ProductListQuery) {
    const { page, limit, skip, search } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await catalogRepository.listProducts(departmentId, {
      skip,
      take: limit,
      search,
      categoryId: query.categoryId,
      isActive: query.isActive,
    });
    return buildPaginatedResult(items.map(formatProduct), total, page, limit);
  },

  async getProduct(departmentId: string, id: string) {
    const p = await catalogRepository.findProduct(departmentId, id);
    if (!p) throw new NotFoundError("Product not found");
    return formatProduct(p);
  },

  async createProduct(departmentId: string, input: CreateProductInput) {
    await assertCategory(departmentId, input.categoryId);
    if (input.variations.some((v) => v.id)) {
      throw new BadRequestError("Validation failed", [{ field: "variations", message: "A new product cannot reference a variation id" }]);
    }
    const image = input.image ? await fileStorage.save("products", input.image, "image") : null;
    try {
      const created = await prisma.$transaction((tx) =>
        catalogRepository.createProduct(
          tx,
          { departmentId, categoryId: input.categoryId, name: input.name, nameAr: input.nameAr, isActive: input.isActive, image },
          input.variations.map(variationData)
        )
      );
      return catalogService.getProduct(departmentId, created.id);
    } catch (err) {
      if (image) await fileStorage.delete(image);
      throw err;
    }
  },

  /**
   * PUT /products/{id}. One transaction: product fields, then the variations
   * sync (update by id, create without id, delete omitted ones). Deleting a sold
   * variation → 409 and nothing changes.
   */
  async updateProduct(departmentId: string, id: string, input: UpdateProductInput) {
    const existing = await catalogRepository.findProduct(departmentId, id);
    if (!existing) throw new NotFoundError("Product not found");
    if (input.categoryId !== undefined) await assertCategory(departmentId, input.categoryId);

    let toDelete: string[] = [];
    if (input.variations) {
      const own = new Set(existing.variations.map((v) => v.id));
      const foreign = input.variations.filter((v) => v.id && !own.has(v.id));
      if (foreign.length > 0) {
        throw new BadRequestError("Validation failed", [{ field: "variations", message: "Variation not found on this product" }]);
      }
      const kept = new Set(input.variations.map((v) => v.id).filter(Boolean));
      toDelete = existing.variations.filter((v) => !kept.has(v.id)).map((v) => v.id);
      if ((await catalogRepository.soldVariationIds(prisma, toDelete)).length > 0) {
        throw new ConflictError(SOLD_VARIATION_MESSAGE);
      }
    }

    const image = input.image ? await fileStorage.save("products", input.image, "image") : null;
    try {
      await prisma.$transaction(async (tx) => {
        const data: Record<string, unknown> = {};
        if (input.name !== undefined) data.name = input.name;
        if (input.nameAr !== undefined) data.nameAr = input.nameAr;
        if (input.categoryId !== undefined) data.categoryId = input.categoryId;
        if (input.isActive !== undefined) data.isActive = input.isActive;
        if (image) data.image = image;
        const res = await catalogRepository.updateProduct(tx, departmentId, id, { ...data, updatedAt: new Date() });
        if (res.count !== 1) throw new NotFoundError("Product not found");

        if (input.variations) {
          if (toDelete.length > 0) {
            const del = await catalogRepository.deleteUnsoldVariations(tx, id, toDelete);
            if (del.count !== toDelete.length) throw new ConflictError(SOLD_VARIATION_MESSAGE);
          }
          for (const v of input.variations.filter((x) => x.id)) {
            const up = await catalogRepository.updateVariation(tx, id, v.id!, variationData(v));
            if (up.count !== 1) throw new ConflictError("Product changed, please retry");
          }
          const fresh = input.variations.filter((x) => !x.id).map(variationData);
          if (fresh.length > 0) await catalogRepository.createVariations(tx, id, fresh);
        }
      });
    } catch (err) {
      if (image) await fileStorage.delete(image);
      throw err;
    }
    if (image && existing.image) await fileStorage.delete(existing.image);
    return catalogService.getProduct(departmentId, id);
  },

  /** DELETE: 409 if the product was already sold (set isActive to false instead). */
  async removeProduct(departmentId: string, id: string) {
    const existing = await catalogRepository.findProduct(departmentId, id);
    if (!existing) throw new NotFoundError("Product not found");
    if (await catalogRepository.productWasSold(id)) throw new ConflictError(SOLD_PRODUCT_MESSAGE);
    const res = await catalogRepository.deleteUnsoldProduct(departmentId, id);
    if (res.count !== 1) throw new ConflictError(SOLD_PRODUCT_MESSAGE);
    if (existing.image) await fileStorage.delete(existing.image);
    return {};
  },
};
