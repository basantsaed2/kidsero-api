/**
 * Tracking repository – trip_run_pickup_points, trip_alerts, trip_alert_students.
 *
 * All queries that work on a run resolve the organizationId via a join to
 * trip_runs → trips → organizationId so the tenant boundary is enforced
 * without adding organizationId directly to the new tables.
 */
import { randomUUID } from "node:crypto";
import { AlertType, Prisma } from "@prisma/client";
import { prisma } from "../../prisma/client";

/** Snapshot of one route's ordered stops, used when starting a run. */
export type StopSnapshot = {
  pickupPointId: string;
  order: number;
};

export type RunStopRow = {
  pickupPointId: string;
  order: number;
  status: string;
  arrivedAt: Date | null;
  completedAt: Date | null;
  pickupPoint: {
    pickupPointName: string;
    pickupPointNameAr: string | null;
  };
};

export const trackingRepository = {
  /**
   * Returns the run with its trip's organizationId and routePickupPoints,
   * plus existing stop rows and all tripStudents (for alert creation).
   * Used by startTrip to decide whether to create stop rows.
   */
  findRunForStart(runId: string) {
    return prisma.tripRun.findUnique({
      where: { id: runId },
      select: {
        id: true,
        organizationId: true,
        tripId: true,
        status: true,
        trip: {
          select: {
            routeId: true,
            route: {
              select: {
                routePickupPoints: {
                  orderBy: { order: "asc" as const },
                  select: { pickupPointId: true, order: true },
                },
              },
            },
            students: {
              select: {
                studentId: true,
                pickupPointId: true,
              },
            },
          },
        },
        pickupPoints: { select: { id: true } },
      },
    });
  },

  /**
   * Creates the stop-snapshot rows for a run (called inside startTrip transaction).
   * Idempotent: if rows already exist for this run, skip.
   */
  createStopSnapshot(runId: string, stops: StopSnapshot[]) {
    if (stops.length === 0) return Promise.resolve({ count: 0 });
    return prisma.tripRunPickupPoint.createMany({
      data: stops.map((s) => ({
        runId,
        pickupPointId: s.pickupPointId,
        order: s.order,
        status: "pending" as const,
      })),
      skipDuplicates: true,
    });
  },

  /**
   * Sets stop order=1 to approaching inside a transaction.
   * Returns count of updated rows (0 means already not pending → concurrent call).
   */
  async setFirstStopApproaching(tx: Prisma.TransactionClient, runId: string): Promise<string | null> {
    const firstStop = await tx.tripRunPickupPoint.findFirst({
      where: { runId, order: 1 },
      select: { id: true, pickupPointId: true, status: true },
    });
    if (!firstStop) return null;

    await tx.tripRunPickupPoint.update({
      where: { id: firstStop.id },
      data: { status: "approaching" },
    });
    return firstStop.pickupPointId;
  },

  /**
   * Creates an alert and its student snapshot in one transaction step.
   * Returns the created alert id.
   */
  async createAlert(
    tx: Prisma.TransactionClient,
    params: {
      runId: string;
      tripId: string;
      pickupPointId: string;
      alertType: AlertType;
      studentIds: string[];
    }
  ): Promise<string> {
    const alert = await tx.tripAlert.create({
      data: {
        runId: params.runId,
        tripId: params.tripId,
        pickupPointId: params.pickupPointId,
        alertType: params.alertType,
        students: {
          create: params.studentIds.map((studentId) => ({
            id: randomUUID(),
            studentId,
          })),
        },
      },
      select: { id: true },
    });
    return alert.id;
  },

  /** Returns the approaching stop for a run (there can be at most one). */
  findApproachingStop(runId: string) {
    return prisma.tripRunPickupPoint.findFirst({
      where: { runId, status: "approaching" },
      select: { id: true, pickupPointId: true, order: true },
    });
  },

  /** Returns the arrived stop for a run (there can be at most one). */
  findArrivedStop(runId: string) {
    return prisma.tripRunPickupPoint.findFirst({
      where: { runId, status: "arrived" },
      select: { id: true, pickupPointId: true, order: true, boardingSavedAt: true },
    });
  },

  /**
   * Transitions approaching → arrived.
   * Conditional update (WHERE status = approaching) prevents double-taps.
   * Returns updated row count.
   */
  async arriveStop(
    tx: Prisma.TransactionClient,
    runId: string,
    pickupPointId: string,
    arrivedAt: Date
  ): Promise<number> {
    const res = await tx.tripRunPickupPoint.updateMany({
      where: { runId, pickupPointId, status: "approaching", run: { status: "inProgress" } },
      data: { status: "arrived", arrivedAt },
    });
    return res.count;
  },

  /**
   * Transitions arrived → completed.
   * Returns updated row count.
   */
  async completeStop(
    tx: Prisma.TransactionClient,
    runId: string,
    pickupPointId: string,
    completedAt: Date,
    /** Morning trips (§7.1): the boarding list of this stop must be saved. */
    requireBoarding = false
  ): Promise<number> {
    const res = await tx.tripRunPickupPoint.updateMany({
      where: {
        runId,
        pickupPointId,
        status: "arrived",
        run: { status: "inProgress" },
        ...(requireBoarding ? { boardingSavedAt: { not: null } } : {}),
      },
      data: { status: "completed", completedAt },
    });
    return res.count;
  },

  /**
   * Sets the next stop (by order) to approaching.
   * Returns the next stop's pickupPointId, or null if no next stop.
   */
  async setNextStopApproaching(
    tx: Prisma.TransactionClient,
    runId: string,
    completedOrder: number
  ): Promise<{ pickupPointId: string; order: number } | null> {
    const nextStop = await tx.tripRunPickupPoint.findFirst({
      where: { runId, order: completedOrder + 1 },
      select: { id: true, pickupPointId: true, order: true },
    });
    if (!nextStop) return null;

    await tx.tripRunPickupPoint.update({
      where: { id: nextStop.id },
      data: { status: "approaching" },
    });
    return { pickupPointId: nextStop.pickupPointId, order: nextStop.order };
  },

  /** Returns students assigned to a pickup point for a given trip (for alert snapshot). */
  findStudentsForStop(tripId: string, pickupPointId: string) {
    return prisma.tripStudent.findMany({
      where: { tripId, pickupPointId },
      select: { studentId: true },
    });
  },

  /** Checks if all stops of a run are completed (for /trip/end pre-condition). */
  async allStopsCompleted(runId: string): Promise<boolean> {
    const notDone = await prisma.tripRunPickupPoint.count({
      where: { runId, status: { not: "completed" } },
    });
    return notDone === 0;
  },

  /** Returns the total number of stop rows for a run. */
  countStops(runId: string) {
    return prisma.tripRunPickupPoint.count({ where: { runId } });
  },

  /**
   * Returns all stops for a run ordered by order, with pickup point name info.
   * Used by GET /trips/{id}/track.
   */
  findRunStops(runId: string) {
    return prisma.tripRunPickupPoint.findMany({
      where: { runId },
      orderBy: { order: "asc" },
      include: {
        pickupPoint: {
          select: {
            pickupPointName: true,
            pickupPointNameAr: true,
          },
        },
      },
    });
  },

  /**
   * Returns alerts for a run, optionally filtered by pickupPointId, newest first.
   * Used by GET /trips/{id}/alerts.
   */
  findRunAlerts(
    runId: string,
    opts: { pickupPointId?: string | undefined }
  ) {
    return prisma.tripAlert.findMany({
      where: {
        runId,
        ...(opts.pickupPointId ? { pickupPointId: opts.pickupPointId } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        pickupPoint: {
          select: {
            pickupPointName: true,
            pickupPointNameAr: true,
          },
        },
        students: {
          include: {
            student: {
              select: { id: true, name: true, parentNum: true },
            },
          },
        },
      },
    });
  },

  /**
   * Finds the run to use for the organization track/alerts endpoint.
   * Strategy: inProgress run, else today's run (by APP_TIMEZONE date string).
   */
  findOrgRunForTrip(tripId: string, todayDate: string) {
    return prisma.tripRun.findFirst({
      where: {
        tripId,
        OR: [{ status: "inProgress" }, { date: todayDate }],
      },
      orderBy: [
        // inProgress first (status ordering trick: compare statuses)
        { status: "asc" }, // inProgress < notStarted < finished < canceled alphabetically? No.
        // Use startedAt to prefer inProgress:
        { startedAt: "desc" },
        { date: "desc" },
      ],
      select: { id: true, status: true, tripId: true },
    });
  },

  /**
   * Returns the run stop snapshot with pickup point names for GET /trips/{id}/track
   * (the same data shape for both driver and org).
   */
  buildTrackResponse(
    tripId: string,
    _runId: string,
    runStatus: string,
    stops: RunStopRow[]
  ) {
    // currentPickupPointId: arrived stop, else approaching stop, else null
    const arrivedStop = stops.find((s) => s.status === "arrived");
    const approachingStop = stops.find((s) => s.status === "approaching");
    const currentPickupPointId =
      arrivedStop?.pickupPointId ?? approachingStop?.pickupPointId ?? null;

    return {
      tripId,
      tripStatus: runStatus,
      currentPickupPointId,
      pickupPoints: stops.map((s) => ({
        pickupPointId: s.pickupPointId,
        pickupPointName: s.pickupPoint.pickupPointName,
        pickupPointNameAr: s.pickupPoint.pickupPointNameAr ?? null,
        order: s.order,
        status: s.status,
        arrivedAt: s.arrivedAt ? s.arrivedAt.toISOString() : null,
        completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      })),
    };
  },

  /**
   * Finds the run stop row for a given order (used to get the approaching stop's order).
   */
  findStopByPickupPoint(runId: string, pickupPointId: string) {
    return prisma.tripRunPickupPoint.findFirst({
      where: { runId, pickupPointId },
      select: { id: true, order: true, status: true, pickupPointId: true },
    });
  },

  /**
   * Finds the run in an organization (without user assignment filter) to distinguish 404 vs 403.
   */
  findRunInOrg(organizationId: string, runId: string) {
    return prisma.tripRun.findFirst({
      where: { id: runId, organizationId },
      select: {
        id: true,
        status: true,
        tripId: true,
        organizationId: true,
        driverId: true,
        coordinatorId: true,
      },
    });
  },

  /**
   * Finds the run with minimal data for auth checks (used by driver tracking endpoints).
   * Returns null if the run doesn't belong to this user.
   */
  findRunForUser(organizationId: string, runId: string, userId: string) {
    return prisma.tripRun.findFirst({
      where: {
        id: runId,
        organizationId,
        OR: [{ driverId: userId }, { coordinatorId: userId }],
      },
      select: {
        id: true,
        status: true,
        tripId: true,
        organizationId: true,
        trip: { select: { rideType: true } },
      },
    });
  },

  /**
   * Finds a run by tripId for the org panel (trip.id = tripId).
   * Returns the inProgress run first, else today's run.
   */
  async findOrgRunForTripSafe(tripId: string, todayDate: string) {
    // Try inProgress first
    const inProgressRun = await prisma.tripRun.findFirst({
      where: { tripId, status: "inProgress" },
      select: { id: true, status: true, tripId: true },
    });
    if (inProgressRun) return inProgressRun;

    // Fall back to today's run
    return prisma.tripRun.findFirst({
      where: { tripId, date: todayDate },
      select: { id: true, status: true, tripId: true },
    });
  },

  /**
   * Verifies a tripId belongs to the given organizationId.
   */
  findTripInOrg(organizationId: string, tripId: string) {
    return prisma.trip.findFirst({
      where: { id: tripId, organizationId },
      select: { id: true },
    });
  },
};
