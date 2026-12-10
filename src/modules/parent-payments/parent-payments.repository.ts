import { PaymentMethodType, PaymentPurpose, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

type Db = Prisma.TransactionClient | typeof prisma;

export const adminPaymentInclude = {
  parent: { select: { id: true, name: true, phone: true } },
  parentPlan: { select: { id: true, name: true, nameAr: true, price: true } },
  student: { select: { id: true, name: true, studentCode: true } },
  paymentMethod: { select: { id: true, name: true, nameAr: true, type: true } },
} satisfies Prisma.PaymentInclude;

export type AdminPaymentRow = Prisma.PaymentGetPayload<{ include: typeof adminPaymentInclude }>;

export const parentPaymentsRepository = {
  /** Subscription and wallet payments. */
  async findManyForAdmin(opts: {
    skip: number;
    take: number;
    status?: PaymentStatus | undefined;
    type?: PaymentMethodType | undefined;
    purpose?: PaymentPurpose | undefined;
  }) {
    const where: Prisma.PaymentWhereInput = {
      purpose: opts.purpose ?? { in: ["subscription", "wallet"] },
    };
    if (opts.status) where.status = opts.status;
    if (opts.type) where.paymentMethod = { type: opts.type };
    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        include: adminPaymentInclude,
      }),
      prisma.payment.count({ where }),
    ]);
    return { items, total };
  },

  findForAdmin(id: string, db: Db = prisma) {
    return db.payment.findUnique({ where: { id }, include: adminPaymentInclude });
  },

  create(tx: Prisma.TransactionClient, data: Prisma.PaymentUncheckedCreateInput) {
    return tx.payment.create({ data });
  },

  /** Conditional decision: only one caller can move a payment out of `from`. */
  decide(tx: Db, id: string, from: PaymentStatus, data: Prisma.PaymentUncheckedUpdateManyInput) {
    return tx.payment.updateMany({ where: { id, status: from }, data });
  },
};
