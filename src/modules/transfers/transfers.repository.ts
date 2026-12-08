import { Prisma, TransferStatus } from "@prisma/client";
import { prisma } from "../../prisma/client";

const orgSelect = { select: { id: true, name: true, nameAr: true } } as const;

export const transferSelect = {
  id: true,
  status: true,
  studentId: true,
  fromOrganizationId: true,
  toOrganizationId: true,
  grade: true,
  classroom: true,
  zoneId: true,
  createdAt: true,
  decidedAt: true,
  student: { select: { id: true, name: true, studentCode: true } },
  fromOrganization: orgSelect,
  toOrganization: orgSelect,
} satisfies Prisma.StudentTransferRequestSelect;

export type TransferRow = Prisma.StudentTransferRequestGetPayload<{ select: typeof transferSelect }>;

export const transfersRepository = {
  findById(db: Prisma.TransactionClient | typeof prisma, id: string) {
    return db.studentTransferRequest.findUnique({ where: { id }, select: transferSelect });
  },

  /** Organization view: only requests TO this organization. */
  async listForOrganization(
    organizationId: string,
    opts: { status?: TransferStatus | undefined; skip: number; take: number }
  ) {
    const where: Prisma.StudentTransferRequestWhereInput = {
      toOrganizationId: organizationId,
      ...(opts.status ? { status: opts.status } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.studentTransferRequest.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: opts.skip,
        take: opts.take,
        select: transferSelect,
      }),
      prisma.studentTransferRequest.count({ where }),
    ]);
    return { items, total };
  },

  findForOrganization(organizationId: string, id: string) {
    return prisma.studentTransferRequest.findFirst({
      where: { id, toOrganizationId: organizationId },
      select: transferSelect,
    });
  },

  /** A request for one of this parent's linked children (any status). */
  findForParent(parentId: string, id: string) {
    return prisma.studentTransferRequest.findFirst({
      where: { id, student: { parentLinks: { some: { parentId } } } },
      select: transferSelect,
    });
  },

  listPendingForParent(parentId: string) {
    return prisma.studentTransferRequest.findMany({
      where: { status: "pending", student: { parentLinks: { some: { parentId } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: transferSelect,
    });
  },

  /** Conditional transition: only a pending request changes. Returns the row count. */
  async decide(
    db: Prisma.TransactionClient | typeof prisma,
    id: string,
    data: { status: TransferStatus; decidedAt: Date; decidedByParentId?: string },
    extraWhere: Prisma.StudentTransferRequestWhereInput = {}
  ): Promise<number> {
    const res = await db.studentTransferRequest.updateMany({
      where: { id, status: "pending", ...extraWhere },
      data,
    });
    return res.count;
  },
};
