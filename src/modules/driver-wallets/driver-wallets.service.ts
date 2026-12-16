/**
 * Aboneh driver wallets (contract v1.7 §20): the organization records the
 * revenue it gives a driver. Nothing here is paid out, and the driver cannot
 * change it. balance is always the sum of the driver's wallet rows.
 */
import { z } from "zod";
import { NotFoundError } from "../../core/errors/app-error";
import { IdempotencyHandle, runIdempotent } from "../../core/middlewares/idempotency.middleware";
import { moneyToNumber, positiveMoneySchema, toDecimal } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { AuditActor, auditRepository } from "../audit/audit.repository";

export const addDriverRevenueSchema = z.object({
  amount: positiveMoneySchema("amount"),
  note: z.string().trim().max(500).nullable().optional(),
});

export type AddDriverRevenueInput = z.infer<typeof addDriverRevenueSchema>;

const notFound = () => new NotFoundError("Driver not found");

export const driverWalletsService = {
  async get(organizationId: string, driverId: string) {
    const driver = await prisma.driver.findFirst({
      where: { id: driverId, organizationId, type: "driver" },
      select: { walletBalance: true },
    });
    if (!driver) throw notFound();
    return { driverId, balance: moneyToNumber(driver.walletBalance) };
  },

  async addRevenue(
    actor: AuditActor,
    organizationId: string,
    driverId: string,
    input: AddDriverRevenueInput,
    idempotency?: IdempotencyHandle
  ) {
    const amount = toDecimal(input.amount);
    return prisma.$transaction((tx) =>
      runIdempotent(tx, idempotency, 201, async () => {
        const updated = await tx.driver.updateMany({
          where: { id: driverId, organizationId, type: "driver" },
          data: { walletBalance: { increment: amount } },
        });
        if (updated.count === 0) throw notFound();
        const { walletBalance } = await tx.driver.findUniqueOrThrow({
          where: { id: driverId },
          select: { walletBalance: true },
        });
        const row = await tx.driverWalletTransaction.create({
          data: { driverId, amount, note: input.note || null },
          select: { note: true, createdAt: true },
        });
        await auditRepository.write(tx, actor, [
          {
            action: "driver.revenue",
            entityType: "driver",
            entityId: driverId,
            before: { walletBalance: walletBalance.sub(amount) },
            after: { walletBalance, amount },
          },
        ]);
        return {
          driverId,
          balance: moneyToNumber(walletBalance),
          note: row.note,
          createdAt: row.createdAt.toISOString(),
        };
      })
    );
  },
};
