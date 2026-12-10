import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { AdminStudentListQuery } from "./students.schema";

/**
 * GET /api/superadmin/students — Read-only platform-wide student list,
 * returning each student's organization details.
 */
export const studentsAdminService = {
  async list(query: AdminStudentListQuery) {
    const { page, limit, skip, search } = parsePagination(query as Record<string, unknown>);

    const where: Prisma.StudentWhereInput = {};
    if (query.organizationId) where.organizationId = query.organizationId;
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { studentCode: { contains: search } },
        { parentNum: { contains: search } },
      ];
    }

    const [rows, total] = await Promise.all([
      prisma.student.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          studentCode: true,
          grade: true,
          classroom: true,
          parentNum: true,
          studentImage: true,
          walletBalance: true,
          zoneId: true,
          zone: { select: { name: true, nameAr: true } },
          organizationId: true,
          organization: {
            select: {
              id: true,
              name: true,
              nameAr: true,
              logo: true,
              status: true,
            },
          },
        },
      }),
      prisma.student.count({ where }),
    ]);

    const items = rows.map((s) => ({
      id: s.id,
      name: s.name,
      studentCode: s.studentCode,
      grade: s.grade,
      classroom: s.classroom,
      parentNum: s.parentNum,
      studentImage: fileStorage.getPublicUrl(s.studentImage),
      walletBalance: moneyToNumber(s.walletBalance),
      zoneId: s.zoneId,
      zoneName: s.zone?.name ?? null,
      zoneNameAr: s.zone?.nameAr ?? null,
      organizationId: s.organizationId,
      organizationName: s.organization?.name ?? null,
      organizationNameAr: s.organization?.nameAr ?? null,
      organization: s.organization
        ? {
            id: s.organization.id,
            name: s.organization.name,
            nameAr: s.organization.nameAr,
            logo: fileStorage.getPublicUrl(s.organization.logo),
            status: s.organization.status,
          }
        : null,
    }));

    return buildPaginatedResult(items, total, page, limit);
  },
};
