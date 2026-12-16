import { Prisma, RideOfferReplyStatus } from "@prisma/client";
import { prisma } from "../../prisma/client";

type Db = Prisma.TransactionClient | typeof prisma;

const replySelect = {
  id: true,
  price: true,
  note: true,
  status: true,
  createdAt: true,
  organization: { select: { id: true, name: true, nameAr: true } },
  driver: { select: { id: true, name: true } },
  vehicle: { select: { id: true, busNum: true, maxSeats: true } },
} satisfies Prisma.RideOfferReplySelect;

const offerSelect = {
  id: true,
  status: true,
  pickupAddress: true,
  pickupLat: true,
  pickupLng: true,
  destinationAddress: true,
  destinationLat: true,
  destinationLng: true,
  suggestedPrice: true,
  date: true,
  time: true,
  createdAt: true,
} satisfies Prisma.RideOfferSelect;

const parentOfferSelect = {
  ...offerSelect,
  student: { select: { id: true, name: true } },
  replies: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }], select: replySelect },
} satisfies Prisma.RideOfferSelect;

export type ReplyRow = Prisma.RideOfferReplyGetPayload<{ select: typeof replySelect }>;
export type OfferRow = Prisma.RideOfferGetPayload<{ select: typeof offerSelect }>;

export const rideOffersRepository = {
  create(data: Prisma.RideOfferUncheckedCreateInput) {
    return prisma.rideOffer.create({ data, select: parentOfferSelect });
  },

  findForParent(parentId: string, id: string) {
    return prisma.rideOffer.findFirst({ where: { id, parentId }, select: parentOfferSelect });
  },

  async listForParent(
    parentId: string,
    opts: { studentId?: string | undefined; skip: number; take: number }
  ) {
    const where = { parentId, ...(opts.studentId ? { studentId: opts.studentId } : {}) };
    const [items, total] = await Promise.all([
      prisma.rideOffer.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: parentOfferSelect,
      }),
      prisma.rideOffer.count({ where }),
    ]);
    return { items, total };
  },

  /** Offers the organization can answer, plus those it already answered. */
  async listForOrganization(organizationId: string, opts: { today: string; skip: number; take: number }) {
    const where: Prisma.RideOfferWhereInput = {
      OR: [{ status: "open", date: { gte: opts.today } }, { replies: { some: { organizationId } } }],
    };
    const [items, total] = await Promise.all([
      prisma.rideOffer.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { ...offerSelect, replies: { where: { organizationId }, select: replySelect } },
      }),
      prisma.rideOffer.count({ where }),
    ]);
    return { items, total };
  },

  /** Locks the offer row: a reply, an accept and a reject never overlap. */
  async lockOffer(tx: Prisma.TransactionClient, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM ride_offers WHERE id = ${id} FOR UPDATE`;
  },

  findOffer(db: Db, id: string) {
    return db.rideOffer.findUnique({
      where: { id },
      select: { id: true, status: true, date: true, parentId: true, studentId: true },
    });
  },

  findReply(db: Db, offerId: string, id: string) {
    return db.rideOfferReply.findFirst({
      where: { id, offerId },
      select: {
        id: true,
        status: true,
        price: true,
        driverId: true,
        vehicleId: true,
        organizationId: true,
        organization: { select: { status: true, billingModel: true, percentage: true } },
      },
    });
  },

  countReplies(db: Db, offerId: string, organizationId: string) {
    return db.rideOfferReply.count({ where: { offerId, organizationId } });
  },

  createReply(db: Db, data: Prisma.RideOfferReplyUncheckedCreateInput) {
    return db.rideOfferReply.create({ data, select: replySelect });
  },

  async setReplyStatus(db: Db, where: Prisma.RideOfferReplyWhereInput, status: RideOfferReplyStatus): Promise<number> {
    const res = await db.rideOfferReply.updateMany({ where, data: { status } });
    return res.count;
  },
};
