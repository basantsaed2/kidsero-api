import { Prisma } from "@prisma/client";
import { forDepartment, prisma } from "../../prisma/client";

type Tx = Prisma.TransactionClient;

export const productInclude = {
  category: { select: { id: true, name: true, nameAr: true } },
  variations: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.ProductInclude;

export type ProductWithDetails = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

/**
 * Department catalog (contract v1.3 §8.3 / §8.4). Reads go through
 * forDepartment(departmentId); transactional writes repeat departmentId in
 * their conditions.
 */
export const catalogRepository = {
  // ── categories ────────────────────────────────────────────────────────────
  async listCategories(departmentId: string, opts: { skip: number; take: number; search?: string | undefined }) {
    const db = forDepartment(departmentId);
    const where: Prisma.ProductCategoryWhereInput = opts.search
      ? { OR: [{ name: { contains: opts.search } }, { nameAr: { contains: opts.search } }] }
      : {};
    const [items, total] = await Promise.all([
      db.productCategory.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: opts.skip, take: opts.take }),
      db.productCategory.count({ where }),
    ]);
    return { items, total };
  },

  findCategory(departmentId: string, id: string) {
    return forDepartment(departmentId).productCategory.findFirst({ where: { id } });
  },

  createCategory(departmentId: string, data: { name: string; nameAr: string }) {
    return forDepartment(departmentId).productCategory.create({ data: { ...data, departmentId } });
  },

  updateCategory(departmentId: string, id: string, data: { name?: string | undefined; nameAr?: string | undefined }) {
    const clean: { name?: string; nameAr?: string } = {};
    if (data.name !== undefined) clean.name = data.name;
    if (data.nameAr !== undefined) clean.nameAr = data.nameAr;
    return forDepartment(departmentId).productCategory.updateMany({ where: { id }, data: { ...clean, updatedAt: new Date() } });
  },

  countProductsInCategory(departmentId: string, categoryId: string) {
    return forDepartment(departmentId).product.count({ where: { categoryId } });
  },

  /** Deletes only a category no product uses. */
  deleteCategoryIfUnused(departmentId: string, id: string) {
    return forDepartment(departmentId).productCategory.deleteMany({ where: { id, products: { none: {} } } });
  },

  // ── products ──────────────────────────────────────────────────────────────
  async listProducts(
    departmentId: string,
    opts: { skip: number; take: number; search?: string | undefined; categoryId?: string | undefined; isActive?: boolean | undefined }
  ) {
    const db = forDepartment(departmentId);
    const where: Prisma.ProductWhereInput = {};
    if (opts.categoryId) where.categoryId = opts.categoryId;
    if (opts.isActive !== undefined) where.isActive = opts.isActive;
    if (opts.search) where.OR = [{ name: { contains: opts.search } }, { nameAr: { contains: opts.search } }];
    const [items, total] = await Promise.all([
      db.product.findMany({ where, include: productInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: opts.skip, take: opts.take }),
      db.product.count({ where }),
    ]);
    return { items: items as ProductWithDetails[], total };
  },

  findProduct(departmentId: string, id: string) {
    return forDepartment(departmentId).product.findFirst({ where: { id }, include: productInclude }) as Promise<ProductWithDetails | null>;
  },

  createProduct(
    tx: Tx,
    data: { departmentId: string; categoryId: string; name: string; nameAr: string; isActive: boolean; image: string | null },
    variations: Array<{ name: string; nameAr: string; price: Prisma.Decimal; isActive: boolean }>
  ) {
    return tx.product.create({ data: { ...data, variations: { create: variations } }, select: { id: true } });
  },

  updateProduct(tx: Tx, departmentId: string, id: string, data: Prisma.ProductUncheckedUpdateManyInput) {
    return tx.product.updateMany({ where: { id, departmentId }, data });
  },

  /** Sold variations (purchase_items rows) among `ids`. */
  async soldVariationIds(db: Tx | typeof prisma, ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await db.purchaseItem.findMany({ where: { variationId: { in: ids } }, select: { variationId: true }, distinct: ["variationId"] });
    return rows.map((r) => r.variationId);
  },

  deleteUnsoldVariations(tx: Tx, productId: string, ids: string[]) {
    return tx.productVariation.deleteMany({ where: { productId, id: { in: ids }, purchaseItems: { none: {} } } });
  },

  updateVariation(tx: Tx, productId: string, id: string, data: { name: string; nameAr: string; price: Prisma.Decimal; isActive: boolean }) {
    return tx.productVariation.updateMany({ where: { id, productId }, data });
  },

  createVariations(tx: Tx, productId: string, rows: Array<{ name: string; nameAr: string; price: Prisma.Decimal; isActive: boolean }>) {
    return tx.productVariation.createMany({ data: rows.map((r) => ({ ...r, productId })) });
  },

  productWasSold(productId: string) {
    return prisma.purchaseItem.count({ where: { productId } }).then((n) => n > 0);
  },

  /** Deletes a product that was never sold (variations and blocks cascade). */
  deleteUnsoldProduct(departmentId: string, id: string) {
    return forDepartment(departmentId).product.deleteMany({ where: { id, purchaseItems: { none: {} } } });
  },

  countForDashboard(departmentId: string) {
    const db = forDepartment(departmentId);
    return Promise.all([db.product.count({ where: {} }), db.productCategory.count({ where: {} })]);
  },
};
