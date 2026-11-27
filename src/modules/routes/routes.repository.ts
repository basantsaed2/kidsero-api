import { Prisma } from "@prisma/client";
import { prisma, forTenant } from "../../prisma/client";
import { RoutePickupPointItem } from "./routes.schema";

const routeInclude = {
  routePickupPoints: {
    orderBy: { order: "asc" as const },
    include: {
      pickupPoint: {
        select: {
          id: true,
          pickupPointName: true,
          pickupPointNameAr: true,
          lat: true,
          lng: true,
        },
      },
    },
  },
} satisfies Prisma.RouteInclude;

export const routesRepository = {
  async findMany(
    organizationId: string,
    opts: { skip: number; take: number; search?: string | undefined }
  ) {
    const db = forTenant(organizationId);
    const where: Record<string, unknown> = {};
    if (opts.search) {
      where.OR = [
        { routeName: { contains: opts.search } },
        { routeNameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      db.route.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        include: routeInclude,
      }),
      db.route.count({ where }),
    ]);

    return { items, total };
  },

  findById(organizationId: string, id: string) {
    return forTenant(organizationId).route.findFirst({
      where: { id },
      include: routeInclude,
    });
  },

  async findPickupPointsInOrg(organizationId: string, ids: string[]) {
    const rows = await forTenant(organizationId).pickupPoint.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },

  create(
    organizationId: string,
    data: {
      routeName: string;
      routeNameAr: string | null;
      pickupPoints: RoutePickupPointItem[];
    }
  ) {
    return forTenant(organizationId).route.create({
      data: {
        organizationId,
        routeName: data.routeName,
        routeNameAr: data.routeNameAr,
        routePickupPoints: {
          create: data.pickupPoints.map((p) => ({
            pickupPointId: p.pickupPointId,
            order: p.order,
          })),
        },
      },
      include: routeInclude,
    });
  },

  async update(
    organizationId: string,
    id: string,
    data: {
      routeName?: string;
      routeNameAr?: string | null;
      pickupPoints?: RoutePickupPointItem[];
    }
  ) {
    // Delete existing route_pickup_points first inside a transaction so reordering
    // (e.g. swapping order 1 <-> 2) never collides with @@unique([routeId, order]).
    return prisma.$transaction(async (tx) => {
      if (data.pickupPoints !== undefined) {
        await tx.routePickupPoint.deleteMany({
          where: { routeId: id, route: { organizationId } },
        });
      }

      const updateData: Prisma.RouteUncheckedUpdateInput = {};
      if (data.routeName !== undefined) updateData.routeName = data.routeName;
      if (data.routeNameAr !== undefined) updateData.routeNameAr = data.routeNameAr;
      if (data.pickupPoints !== undefined) {
        updateData.routePickupPoints = {
          create: data.pickupPoints.map((p) => ({
            pickupPointId: p.pickupPointId,
            order: p.order,
          })),
        };
      }

      return tx.route.update({
        where: { id, organizationId },
        data: updateData,
        include: routeInclude,
      });
    });
  },

  async isInUse(organizationId: string, id: string): Promise<boolean> {
    const count = await forTenant(organizationId).trip.count({
      where: { routeId: id },
    });
    return count > 0;
  },

  delete(organizationId: string, id: string) {
    return forTenant(organizationId).route.delete({ where: { id } });
  },
};
