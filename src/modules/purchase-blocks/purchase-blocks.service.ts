import { Prisma } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { parentCatalogRepository } from "../catalog/parent-catalog.repository";
import { BlockRow, purchaseBlocksRepository } from "./purchase-blocks.repository";
import { CreateBlockInput } from "./purchase-blocks.schema";

export const BLOCK_EXISTS_MESSAGE = "This block already exists";

/** Contract v1.3 §9.4 block object. */
export function formatBlock(b: BlockRow) {
  return {
    id: b.id,
    studentId: b.studentId,
    categoryId: b.categoryId,
    categoryName: b.category?.name ?? null,
    categoryNameAr: b.category?.nameAr ?? null,
    productId: b.productId,
    productName: b.product?.name ?? null,
    productNameAr: b.product?.nameAr ?? null,
  };
}

async function linkedOrganization(parentId: string, studentId: string) {
  const link = await parentCatalogRepository.linkedStudentOrganization(parentId, studentId);
  if (!link) throw new NotFoundError("Student not found");
  return link.organizationId;
}

/** Parent purchase blocks (contract v1.3 §9.4). The Pro gate is the route's requireProPlan("financial"). */
export const purchaseBlocksService = {
  async create(parentId: string, input: CreateBlockInput) {
    const organizationId = await linkedOrganization(parentId, input.studentId);
    const categoryId = input.categoryId ?? null;
    const productId = input.productId ?? null;

    // The category or product must belong to a department of the child's current organization.
    if (categoryId) {
      if (!organizationId || !(await purchaseBlocksRepository.findCategoryInOrganization(categoryId, organizationId))) {
        throw new NotFoundError("Category not found");
      }
    } else if (!organizationId || !(await purchaseBlocksRepository.findProductInOrganization(productId!, organizationId))) {
      throw new NotFoundError("Product not found");
    }

    const targetKey = categoryId ? `category:${categoryId}` : `product:${productId}`;
    if (await purchaseBlocksRepository.findExisting(parentId, input.studentId, targetKey)) {
      throw new ConflictError(BLOCK_EXISTS_MESSAGE);
    }
    try {
      const created = await purchaseBlocksRepository.create({ parentId, studentId: input.studentId, categoryId, productId, targetKey });
      return formatBlock(created);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictError(BLOCK_EXISTS_MESSAGE);
      throw err;
    }
  },

  /** This parent's blocks for a linked child. */
  async list(parentId: string, studentId: string) {
    await linkedOrganization(parentId, studentId);
    return (await purchaseBlocksRepository.list(parentId, studentId)).map(formatBlock);
  },

  /** 404 when the block is not owned by this parent. */
  async remove(parentId: string, id: string) {
    const res = await purchaseBlocksRepository.deleteOwned(parentId, id);
    if (res.count !== 1) throw new NotFoundError("Block not found");
    return {};
  },
};
