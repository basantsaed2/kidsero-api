import { NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { parentCatalogRepository } from "./parent-catalog.repository";
import { ParentProductsQuery } from "./parent-catalog.schema";

const departmentNotFound = () => new NotFoundError("Department not found");

/** Parent app (contract v1.3 §9.3). The Pro gate is the route's requireProPlan("financial"). */
export const parentCatalogService = {
  /** GET /departments: departments of the children's current organizations. */
  async listDepartments(parentId: string) {
    const orgIds = await parentCatalogRepository.childOrganizationIds(parentId);
    if (orgIds.length === 0) return [];
    const rows = await parentCatalogRepository.listDepartments(orgIds);
    return rows.map((d) => ({
      id: d.id,
      name: d.name,
      nameAr: d.nameAr,
      logo: fileStorage.getPublicUrl(d.logo),
      organizationId: d.organizationId,
      organizationName: d.organization.name,
      organizationNameAr: d.organization.nameAr,
    }));
  },

  /**
   * GET /departments/{id}/products: the student must be linked and the
   * department must belong to the student's current organization (else 404).
   * Active products with their active variations; a product without an active
   * variation is left out. isBlocked = this parent blocked the product or its
   * category for this student.
   */
  async listProducts(parentId: string, departmentId: string, query: ParentProductsQuery) {
    const link = await parentCatalogRepository.linkedStudentOrganization(parentId, query.studentId);
    if (!link) throw new NotFoundError("Student not found");
    const department = await parentCatalogRepository.findDepartment(departmentId);
    if (!department || !link.organizationId || department.organizationId !== link.organizationId) {
      throw departmentNotFound();
    }
    const [products, blocks] = await Promise.all([
      parentCatalogRepository.listActiveProducts(departmentId, query.categoryId),
      parentCatalogRepository.parentBlocks(parentId, query.studentId),
    ]);
    const blockedProducts = new Set(blocks.map((b) => b.productId).filter(Boolean));
    const blockedCategories = new Set(blocks.map((b) => b.categoryId).filter(Boolean));
    return products
      .filter((p) => p.variations.length > 0)
      .map((p) => {
        const isBlocked = blockedProducts.has(p.id) || blockedCategories.has(p.categoryId);
        return {
          id: p.id,
          name: p.name,
          nameAr: p.nameAr,
          image: fileStorage.getPublicUrl(p.image),
          categoryId: p.categoryId,
          categoryName: p.category.name,
          categoryNameAr: p.category.nameAr,
          isBlocked,
          variations: p.variations.map((v) => ({
            id: v.id,
            name: v.name,
            nameAr: v.nameAr,
            price: moneyToNumber(v.price),
            isBlocked,
          })),
        };
      });
  },

  /** GET /departments/{id}/categories: the department must belong to a linked child's current organization. */
  async listCategories(parentId: string, departmentId: string) {
    const department = await parentCatalogRepository.findDepartment(departmentId);
    const orgIds = await parentCatalogRepository.childOrganizationIds(parentId);
    if (!department || !orgIds.includes(department.organizationId)) throw departmentNotFound();
    return parentCatalogRepository.listCategories(departmentId);
  },
};
