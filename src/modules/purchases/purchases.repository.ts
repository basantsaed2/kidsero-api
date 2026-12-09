import { Prisma } from "@prisma/client";
import { forDepartment, prisma } from "../../prisma/client";

type Tx = Prisma.TransactionClient;

export const purchaseInclude = {
  student: { select: { id: true, name: true, studentCode: true } },
  department: { select: { id: true, name: true, nameAr: true } },
  items: { orderBy: { position: "asc" } },
} satisfies Prisma.PurchaseInclude;

export type PurchaseWithItems = Prisma.PurchaseGetPayload<{ include: typeof purchaseInclude }>;

export const purchasesRepository = {
  /** The student with this studentCode (v1.5 §12.2), only when the student is in `organizationId`. */
  findStudentByCode(tx: Tx, studentCode: string, organizationId: string) {
    return tx.student.findFirst({
      where: { studentCode, organizationId },
      select: { id: true, name: true, studentCode: true, walletBalance: true },
    });
  },

  findProductsForSale(tx: Tx, departmentId: string, productIds: string[]) {
    return tx.product.findMany({
      where: { id: { in: productIds }, departmentId },
      select: {
        id: true,
        name: true,
        nameAr: true,
        isActive: true,
        categoryId: true,
        category: { select: { name: true, nameAr: true } },
        variations: { select: { id: true, name: true, nameAr: true, price: true, isActive: true } },
      },
    });
  },

  findMatchingBlock(tx: Tx, studentId: string, productIds: string[], categoryIds: string[]) {
    return tx.purchaseBlock.findFirst({
      where: { studentId, OR: [{ productId: { in: productIds } }, { categoryId: { in: categoryIds } }] },
      select: { id: true },
    });
  },

  /** Conditional decrement: never below 0, even with concurrent payments. */
  debitWallet(tx: Tx, studentId: string, organizationId: string, total: Prisma.Decimal) {
    return tx.student.updateMany({
      where: { id: studentId, organizationId, walletBalance: { gte: total } },
      data: { walletBalance: { decrement: total } },
    });
  },

  walletBalance(tx: Tx, studentId: string) {
    return tx.student.findUnique({ where: { id: studentId }, select: { walletBalance: true } });
  },

  create(
    tx: Tx,
    data: { departmentId: string; studentId: string; total: Prisma.Decimal },
    items: Prisma.PurchaseItemCreateWithoutPurchaseInput[] | Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput[]
  ) {
    return tx.purchase.create({
      data: { ...data, items: { create: items as Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput[] } },
      include: purchaseInclude,
    });
  },

  async listForStudent(studentId: string, createdAt: Prisma.DateTimeFilter | undefined, skip: number, take: number) {
    const where: Prisma.PurchaseWhereInput = { studentId, ...(createdAt ? { createdAt } : {}) };
    const [items, total] = await Promise.all([
      prisma.purchase.findMany({ where, include: purchaseInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take }),
      prisma.purchase.count({ where }),
    ]);
    return { items: items as PurchaseWithItems[], total };
  },

  /** Sales of one department in a createdAt range (forDepartment scope). */
  salesSummary(departmentId: string, createdAt: Prisma.DateTimeFilter) {
    return forDepartment(departmentId).purchase.aggregate({ where: { createdAt }, _sum: { total: true }, _count: { _all: true } });
  },

  itemsByCategory(departmentId: string, createdAt: Prisma.DateTimeFilter) {
    return prisma.purchaseItem.groupBy({
      by: ["categoryId"],
      where: { purchase: { departmentId, createdAt } },
      _sum: { quantity: true, lineTotal: true },
    });
  },

  itemsByVariation(departmentId: string, createdAt: Prisma.DateTimeFilter) {
    return prisma.purchaseItem.groupBy({
      by: ["productId", "variationId"],
      where: { purchase: { departmentId, createdAt } },
      _sum: { quantity: true, lineTotal: true },
    });
  },

  /** Current names; a missing category falls back to the latest snapshot. */
  async namesFor(departmentId: string, categoryIds: string[], variationIds: string[]) {
    const [categories, variations, snapshots] = await Promise.all([
      forDepartment(departmentId).productCategory.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true, nameAr: true } }),
      prisma.productVariation.findMany({
        where: { id: { in: variationIds } },
        select: { id: true, name: true, nameAr: true, product: { select: { id: true, name: true, nameAr: true } } },
      }),
      prisma.purchaseItem.findMany({
        where: { categoryId: { in: categoryIds }, purchase: { departmentId } },
        select: { categoryId: true, categoryName: true, categoryNameAr: true },
        orderBy: { purchase: { createdAt: "desc" } },
        distinct: ["categoryId"],
      }),
    ]);
    return { categories, variations, snapshots };
  },
};
