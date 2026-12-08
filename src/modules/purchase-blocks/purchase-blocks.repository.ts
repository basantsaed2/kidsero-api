import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

export const blockSelect = {
  id: true,
  studentId: true,
  categoryId: true,
  productId: true,
  category: { select: { name: true, nameAr: true } },
  product: { select: { name: true, nameAr: true } },
} satisfies Prisma.PurchaseBlockSelect;

export type BlockRow = Prisma.PurchaseBlockGetPayload<{ select: typeof blockSelect }>;

export const purchaseBlocksRepository = {
  /** The category, when its department is in `organizationId`. */
  findCategoryInOrganization(categoryId: string, organizationId: string) {
    return prisma.productCategory.findFirst({ where: { id: categoryId, department: { organizationId } }, select: { id: true } });
  },

  findProductInOrganization(productId: string, organizationId: string) {
    return prisma.product.findFirst({ where: { id: productId, department: { organizationId } }, select: { id: true } });
  },

  findExisting(parentId: string, studentId: string, targetKey: string) {
    return prisma.purchaseBlock.findUnique({
      where: { parentId_studentId_targetKey: { parentId, studentId, targetKey } },
      select: { id: true },
    });
  },

  create(data: { parentId: string; studentId: string; categoryId: string | null; productId: string | null; targetKey: string }) {
    return prisma.purchaseBlock.create({ data, select: blockSelect });
  },

  list(parentId: string, studentId: string) {
    return prisma.purchaseBlock.findMany({ where: { parentId, studentId }, select: blockSelect, orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
  },

  deleteOwned(parentId: string, id: string) {
    return prisma.purchaseBlock.deleteMany({ where: { id, parentId } });
  },
};
