import { PaymentMethodType, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

type Db = Prisma.TransactionClient | typeof prisma;

/** Payment statuses that keep a method in use (DELETE → 409). processing is included (provisional). */
export const IN_USE_PAYMENT_STATUSES = ["pending", "processing"] as const;

export const paymentMethodsRepository = {
  async findMany(opts: { skip: number; take: number; type?: PaymentMethodType | undefined; isActive?: boolean | undefined }) {
    const where: Prisma.PaymentMethodWhereInput = {};
    if (opts.type) where.type = opts.type;
    if (opts.isActive !== undefined) where.isActive = opts.isActive;
    const [items, total] = await Promise.all([
      prisma.paymentMethod.findMany({ where, skip: opts.skip, take: opts.take, orderBy: [{ createdAt: "desc" }, { id: "asc" }] }),
      prisma.paymentMethod.count({ where }),
    ]);
    return { items, total };
  },

  findById(id: string, db: Db = prisma) {
    return db.paymentMethod.findUnique({ where: { id } });
  },

  /** Parent list: active methods only, the default first. */
  listActive() {
    return prisma.paymentMethod.findMany({
      where: { isActive: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    });
  },

  listActiveIntegrations() {
    return prisma.paymentMethod.findMany({
      where: { isActive: true, type: "integration" },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    });
  },

  create(tx: Prisma.TransactionClient, data: Prisma.PaymentMethodUncheckedCreateInput) {
    return tx.paymentMethod.create({ data });
  },

  update(tx: Prisma.TransactionClient, id: string, data: Prisma.PaymentMethodUncheckedUpdateInput) {
    return tx.paymentMethod.update({ where: { id }, data });
  },

  /** Clears the default on every other method (same transaction as the save). */
  clearOtherDefaults(tx: Prisma.TransactionClient, id: string) {
    return tx.paymentMethod.updateMany({
      where: { defaultSlot: true, id: { not: id } },
      data: { isDefault: false, defaultSlot: null },
    });
  },

  countBlockingPayments(id: string) {
    return prisma.payment.count({ where: { paymentMethodId: id, status: { in: [...IN_USE_PAYMENT_STATUSES] } } });
  },

  delete(id: string) {
    return prisma.paymentMethod.delete({ where: { id } });
  },
};
