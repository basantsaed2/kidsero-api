import { Prisma } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

const studentInclude = {
  zone: { select: { name: true, nameAr: true } },
} satisfies Prisma.StudentInclude;

export const studentsRepository = {
  async findMany(
    organizationId: string,
    opts: {
      skip: number;
      take: number;
      search?: string | undefined;
      grade?: string | undefined;
      classroom?: string | undefined;
      zoneId?: string | undefined;
    }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = {};
    if (opts.grade) where.grade = opts.grade;
    if (opts.classroom) where.classroom = opts.classroom;
    if (opts.zoneId) where.zoneId = opts.zoneId;
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { studentCode: { contains: opts.search } },
        { parentNum: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.student.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: studentInclude,
      }),
      db.student.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string, id: string) {
    return forTenant(organizationId).student.findFirst({
      where: { id },
      include: studentInclude,
    });
  },

  async findZoneInOrgCity(organizationId: string, zoneId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { cityId: true },
    });
    if (!org) return null;

    return prisma.zone.findFirst({
      where: { id: zoneId, cityId: org.cityId },
      select: { id: true },
    });
  },

  async findLatestStudentCode(): Promise<string | null> {
    const latest = await prisma.student.findFirst({
      orderBy: { studentCode: "desc" },
      select: { studentCode: true },
    });
    return latest?.studentCode ?? null;
  },

  create(
    organizationId: string,
    data: {
      name: string;
      studentCode: string;
      grade: string;
      classroom: string;
      zoneId: string;
      parentNum: string;
      studentImage: string | null;
    }
  ) {
    return forTenant(organizationId).student.create({
      data: { ...data, organizationId },
      include: studentInclude,
    });
  },

  update(
    organizationId: string,
    id: string,
    data: {
      name?: string;
      grade?: string;
      classroom?: string;
      zoneId?: string;
      parentNum?: string;
      studentImage?: string | null;
    }
  ) {
    return forTenant(organizationId).student.update({
      where: { id },
      data,
      include: studentInclude,
    });
  },

  async isInUse(organizationId: string, id: string): Promise<boolean> {
    const count = await forTenant(organizationId).tripStudent.count({
      where: { studentId: id, trip: { organizationId } },
    });
    return count > 0;
  },

  delete(organizationId: string, id: string) {
    return forTenant(organizationId).student.delete({ where: { id } });
  },
};
