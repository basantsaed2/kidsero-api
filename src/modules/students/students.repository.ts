import { Prisma } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";

const studentInclude = {
  zone: { select: { name: true, nameAr: true } },
  // Shown as parentNum2 when the school typed none: the first linked parent with an alternative phone.
  parentLinks: {
    where: { parent: { alternativePhone: { not: null } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 1,
    select: { parent: { select: { alternativePhone: true } } },
  },
} satisfies Prisma.StudentInclude;

const subscribedTo = (organizationId: string): Prisma.StudentWhereInput => ({
  abonehSubscriptions: { some: { organizationId, status: "accepted" } },
});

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
    },
    /** Contract v1.7 §20: the students subscribed to this Aboneh, not those placed in it. */
    aboneh = false
  ) {
    const db = aboneh ? prisma : forTenant(organizationId);
    const where: Prisma.StudentWhereInput = aboneh ? subscribedTo(organizationId) : {};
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
      (db as typeof prisma).student.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: studentInclude,
      }),
      (db as typeof prisma).student.count({ where }),
    ]);

    return { items, total };
  },

  findSubscribedById(organizationId: string, id: string) {
    return prisma.student.findFirst({
      where: { id, ...subscribedTo(organizationId) },
      include: studentInclude,
    });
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
    // Longest first: as plain text "STU-9999" sorts after "STU-10000".
    const rows = await prisma.$queryRaw<Array<{ student_code: string }>>`
      SELECT student_code FROM students ORDER BY CHAR_LENGTH(student_code) DESC, student_code DESC LIMIT 1`;
    return rows[0]?.student_code ?? null;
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
      parentNum2: string | null;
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
      parentNum2?: string | null;
      studentImage?: string | null;
    }
  ) {
    return forTenant(organizationId).student.update({
      where: { id },
      data,
      include: studentInclude,
    });
  },
};
