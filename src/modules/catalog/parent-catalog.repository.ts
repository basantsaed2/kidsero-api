import { prisma } from "../../prisma/client";

/** Parent views of the department catalogs (contract v1.3 §9.3). */
export const parentCatalogRepository = {
  /** Current organizations of the parent's linked children. */
  async childOrganizationIds(parentId: string): Promise<string[]> {
    const links = await prisma.parentStudent.findMany({
      where: { parentId, student: { organizationId: { not: null } } },
      select: { student: { select: { organizationId: true } } },
    });
    return [...new Set(links.map((l) => l.student.organizationId).filter((id): id is string => !!id))];
  },

  /** The linked child's current organization, or undefined when not linked. */
  async linkedStudentOrganization(parentId: string, studentId: string): Promise<{ organizationId: string | null } | undefined> {
    const link = await prisma.parentStudent.findUnique({
      where: { parentId_studentId: { parentId, studentId } },
      select: { student: { select: { organizationId: true } } },
    });
    return link ? { organizationId: link.student.organizationId } : undefined;
  },

  listDepartments(organizationIds: string[]) {
    return prisma.financialDepartment.findMany({
      where: { organizationId: { in: organizationIds } },
      select: {
        id: true,
        name: true,
        nameAr: true,
        logo: true,
        organizationId: true,
        organization: { select: { name: true, nameAr: true } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  },

  findDepartment(id: string) {
    return prisma.financialDepartment.findUnique({ where: { id }, select: { id: true, organizationId: true } });
  },

  listActiveProducts(departmentId: string, categoryId?: string) {
    return prisma.product.findMany({
      where: { departmentId, isActive: true, ...(categoryId ? { categoryId } : {}) },
      select: {
        id: true,
        name: true,
        nameAr: true,
        image: true,
        categoryId: true,
        category: { select: { name: true, nameAr: true } },
        variations: {
          where: { isActive: true },
          select: { id: true, name: true, nameAr: true, price: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  },

  listCategories(departmentId: string) {
    return prisma.productCategory.findMany({
      where: { departmentId },
      select: { id: true, name: true, nameAr: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  },

  parentBlocks(parentId: string, studentId: string) {
    return prisma.purchaseBlock.findMany({ where: { parentId, studentId }, select: { categoryId: true, productId: true } });
  },
};
