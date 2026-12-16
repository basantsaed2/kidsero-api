import { prisma } from "../../prisma/client";
import { riderOfOrganizationWhere } from "../aboneh/aboneh-membership";
import { activeSubscriptionWhere } from "../subscriptions/subscriptions.repository";

/**
 * Read-only queries behind the trip:status / trip:location audiences
 * (contract v1.3 §0.10). Run after the commit, never inside a transaction.
 */
export const tripRealtimeRepository = {
  findRun(runId: string) {
    return prisma.tripRun.findUnique({
      where: { id: runId },
      select: { id: true, tripId: true, organizationId: true, status: true },
    });
  },

  /**
   * location:update: the run must belong to the caller's organization, be
   * assigned to the caller (driver or coordinator) and the organization must
   * still be active.
   */
  findRunForLocation(runId: string, userId: string, organizationId: string) {
    return prisma.tripRun.findFirst({
      where: {
        id: runId,
        organizationId,
        organization: { status: "active" },
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      select: { id: true, tripId: true, organizationId: true, status: true },
    });
  },

  /** The stop the bus is heading to or standing at (approaching or arrived), or null. */
  findCurrentStop(runId: string) {
    return prisma.tripRunPickupPoint.findFirst({
      where: { runId, status: { in: ["approaching", "arrived"] } },
      orderBy: { order: "asc" },
      select: { pickupPointId: true },
    });
  },

  /**
   * Parents who receive live tracking for a trip: linked to a student of the
   * trip who is currently in the trip's organization, with an active
   * subscription that includes tracking. One query (no N+1).
   */
  async findTrackingParentIds(tripId: string, organizationId: string, today: string): Promise<string[]> {
    const rows = await prisma.parentSubscription.findMany({
      where: {
        ...activeSubscriptionWhere(today),
        includesTracking: true,
        parent: {
          children: { some: { student: { ...riderOfOrganizationWhere(organizationId), tripStudents: { some: { tripId } } } } },
        },
      },
      select: { parentId: true },
      distinct: ["parentId"],
    });
    return rows.map((r) => r.parentId);
  },
};
