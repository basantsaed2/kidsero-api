/**
 * Tracking service – implements pickup-point state machine.
 *
 * State machine (per stop, per run):
 *   pending → approaching → arrived → completed  (never backwards, never skip)
 *
 * Alert creation rules:
 *   - approaching alert: when a stop becomes approaching (start-trip for stop 1,
 *     complete-stop for all subsequent stops).
 *   - arrived alert: when the driver taps Arrived.
 *
 * Concurrency: every state transition uses a conditional updateMany
 * (WHERE status = expected) so two concurrent taps can never both succeed.
 *
 * "Today" is always determined by APP_TIMEZONE (Africa/Cairo) via getTodayDate().
 */
import { ConflictError, ForbiddenError, NotFoundError } from "../../core/errors/app-error";
import { getTodayDate } from "../trips/trip-dates";
import { trackingRepository } from "./tracking.repository";
import { prisma } from "../../prisma/client";
import { createParentNotifications } from "../../services/notifications/parent-notifications";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { BOARDING_REQUIRED_MESSAGE } from "../attendance/attendance.service";
import { publishTripStatus } from "../realtime/trip-realtime.service";

export const trackingService = {
  /**
   * Called by POST /trip/start (driver panel).
   * Creates the stop snapshot and sets order=1 to approaching + stores alert,
   * all in a single transaction.
   * Returns { currentPickupPointId } to augment the start-trip response.
   */
  async onTripStart(runId: string): Promise<{ currentPickupPointId: string | null }> {
    const run = await trackingRepository.findRunForStart(runId);
    if (!run) return { currentPickupPointId: null };

    const stops = run.trip.route.routePickupPoints;
    if (stops.length === 0) {
      // No stops on this route — just start, nothing to track
      return { currentPickupPointId: null };
    }

    // Build snapshot; skip if already created (idempotent)
    if (run.pickupPoints.length === 0) {
      await trackingRepository.createStopSnapshot(
        runId,
        stops.map((s) => ({ pickupPointId: s.pickupPointId, order: s.order }))
      );
    }

    // Students assigned to stop order=1
    const firstStopId = stops[0]!.pickupPointId;
    const studentsForFirst = await trackingRepository.findStudentsForStop(
      run.tripId,
      firstStopId
    );

    let currentPickupPointId: string | null = null;

    await prisma.$transaction(async (tx) => {
      currentPickupPointId = await trackingRepository.setFirstStopApproaching(tx, runId);

      if (currentPickupPointId) {
        await trackingRepository.createAlert(tx, {
          runId,
          tripId: run.tripId,
          pickupPointId: currentPickupPointId,
          alertType: "approaching",
          studentIds: studentsForFirst.map((s) => s.studentId),
        });
      }
    });

    return { currentPickupPointId };
  },

  /**
   * POST /trip/pickup-point/arrive (driver panel).
   * The stop must be the current approaching stop and the run must be inProgress.
   */
  async arriveStop(
    organizationId: string,
    userId: string,
    runId: string,
    pickupPointId: string
  ) {
    // Auth: run must belong to this user
    const run = await trackingRepository.findRunForUser(organizationId, runId, userId);
    if (!run) throw new NotFoundError("Trip not found");
    if (run.status !== "inProgress") {
      throw new ConflictError("Trip is not in progress");
    }

    // The stop must currently be approaching
    const approaching = await trackingRepository.findApproachingStop(runId);
    if (!approaching || approaching.pickupPointId !== pickupPointId) {
      throw new ConflictError(
        "This pickup point is not the current approaching stop"
      );
    }

    const now = new Date();
    let alertId: string | null = null;

    await prisma.$transaction(async (tx) => {
      const count = await trackingRepository.arriveStop(tx, runId, pickupPointId, now);
      if (count === 0) {
        throw new ConflictError(
          "This pickup point is not the current approaching stop"
        );
      }

      const studentsForStop = await trackingRepository.findStudentsForStop(
        run.tripId,
        pickupPointId
      );
      alertId = await trackingRepository.createAlert(tx, {
        runId,
        tripId: run.tripId,
        pickupPointId,
        alertType: "arrived",
        studentIds: studentsForStop.map((s) => s.studentId),
      });

      // Parent app (contract v2 §4.7): arrived / driverComing / stopUpdated.
      await createParentNotifications(tx, {
        organizationId: run.organizationId,
        tripId: run.tripId,
        runId,
        event: { kind: "arrive", stop: { pickupPointId, order: approaching.order } },
      });
    });

    // Push delivery and realtime run after the commit and can never fail this check-in.
    kickPushDispatch();
    publishTripStatus(runId, { pickupPointId, pickupPointStatus: "arrived" });

    return {
      tripId: runId,
      pickupPointId,
      order: approaching.order,
      status: "arrived" as const,
      arrivedAt: now.toISOString(),
      alert: { id: alertId!, alertType: "arrived" as const },
    };
  },

  /**
   * POST /trip/pickup-point/complete (driver panel).
   * The stop must be the current arrived stop and the run must be inProgress.
   * Sets next stop to approaching and stores an approaching alert.
   */
  async completeStop(
    organizationId: string,
    userId: string,
    runId: string,
    pickupPointId: string
  ) {
    const run = await trackingRepository.findRunForUser(organizationId, runId, userId);
    if (!run) throw new NotFoundError("Trip not found");
    if (run.status !== "inProgress") {
      throw new ConflictError("Trip is not in progress");
    }

    const arrived = await trackingRepository.findArrivedStop(runId);
    if (!arrived || arrived.pickupPointId !== pickupPointId) {
      throw new ConflictError("This pickup point is not the current arrived stop");
    }

    // Contract v1.3 §7.1: a morning stop needs its boarding list before complete.
    const isMorning = run.trip?.rideType === "morning";
    if (isMorning && !arrived.boardingSavedAt) {
      throw new ConflictError(BOARDING_REQUIRED_MESSAGE);
    }

    const now = new Date();
    const { nextStop, alertId } = await prisma.$transaction(async (tx) => {
      const count = await trackingRepository.completeStop(tx, runId, pickupPointId, now, isMorning);
      if (count === 0) {
        throw new ConflictError("This pickup point is not the current arrived stop");
      }

      const next = await trackingRepository.setNextStopApproaching(tx, runId, arrived.order);
      let createdAlertId: string | null = null;

      if (next) {
        const studentsForNext = await trackingRepository.findStudentsForStop(
          run.tripId,
          next.pickupPointId
        );
        createdAlertId = await trackingRepository.createAlert(tx, {
          runId,
          tripId: run.tripId,
          pickupPointId: next.pickupPointId,
          alertType: "approaching",
          studentIds: studentsForNext.map((s) => s.studentId),
        });
      }

      // Parent app (contract v2 §4.7): stopUpdated for the other children.
      await createParentNotifications(tx, {
        organizationId: run.organizationId,
        tripId: run.tripId,
        runId,
        event: { kind: "complete", stop: { pickupPointId, order: arrived.order } },
      });

      return { nextStop: next, alertId: createdAlertId };
    });

    // Push delivery and realtime run after the commit and can never fail this check-in.
    kickPushDispatch();
    publishTripStatus(runId, { pickupPointId, pickupPointStatus: "completed" });

    return {
      tripId: runId,
      completedPickupPointId: pickupPointId,
      nextPickupPoint: nextStop
        ? { pickupPointId: nextStop.pickupPointId, order: nextStop.order, status: "approaching" as const }
        : null,
      alert: nextStop && alertId
        ? { id: alertId, alertType: "approaching" as const, pickupPointId: nextStop.pickupPointId }
        : null,
    };
  },

  /**
   * GET /trips/{id}/track — driver panel.
   * {id} = trip_run.id. 404 if missing/other org; 403 if not assigned; 409 if notStarted.
   */
  async getDriverTrack(
    organizationId: string,
    userId: string,
    runId: string
  ) {
    const run = await trackingRepository.findRunInOrg(organizationId, runId);
    if (!run) throw new NotFoundError("Trip not found");
    if (run.driverId !== userId && run.coordinatorId !== userId) {
      throw new ForbiddenError("Trip not assigned to you");
    }

    if (run.status === "notStarted") {
      throw new ConflictError("Trip has not started yet");
    }

    const stops = await trackingRepository.findRunStops(runId);
    return trackingRepository.buildTrackResponse(runId, runId, run.status, stops);
  },

  /**
   * GET /trips/{id}/alerts — driver panel.
   * {id} = trip_run.id.
   */
  async getDriverAlerts(
    organizationId: string,
    userId: string,
    runId: string,
    pickupPointId?: string
  ) {
    const run = await trackingRepository.findRunForUser(organizationId, runId, userId);
    if (!run) throw new NotFoundError("Trip not found");

    const [alerts, stops] = await Promise.all([
      trackingRepository.findRunAlerts(runId, { pickupPointId }),
      trackingRepository.findRunStops(runId),
    ]);
    const orderByPickupPoint = new Map(stops.map((s) => [s.pickupPointId, s.order]));
    return formatAlerts(alerts, runId, orderByPickupPoint);
  },

  /**
   * GET /trips/{id}/track — org panel.
   * {id} = trip.id. Uses inProgress run, else today's run.
   * Returns 409 if the selected run is notStarted.
   */
  async getOrgTrack(organizationId: string, tripId: string) {
    // Verify trip belongs to org
    const trip = await trackingRepository.findTripInOrg(organizationId, tripId);
    if (!trip) throw new NotFoundError("Trip not found");

    const today = getTodayDate();
    const run = await trackingRepository.findOrgRunForTripSafe(tripId, today);
    if (!run) throw new ConflictError("No run available for this trip today");

    if (run.status === "notStarted") {
      throw new ConflictError("Trip has not started yet");
    }

    const stops = await trackingRepository.findRunStops(run.id);
    return trackingRepository.buildTrackResponse(tripId, run.id, run.status, stops);
  },

  /**
   * GET /trips/{id}/alerts — org panel.
   * {id} = trip.id. Uses inProgress run, else today's run.
   */
  async getOrgAlerts(
    organizationId: string,
    tripId: string,
    pickupPointId?: string
  ) {
    const trip = await trackingRepository.findTripInOrg(organizationId, tripId);
    if (!trip) throw new NotFoundError("Trip not found");

    const today = getTodayDate();
    const run = await trackingRepository.findOrgRunForTripSafe(tripId, today);
    if (!run) return []; // No run today yet

    const [alerts, stops] = await Promise.all([
      trackingRepository.findRunAlerts(run.id, { pickupPointId }),
      trackingRepository.findRunStops(run.id),
    ]);
    const orderByPickupPoint = new Map(stops.map((s) => [s.pickupPointId, s.order]));
    return formatAlerts(alerts, tripId, orderByPickupPoint);
  },

  /**
   * Checks that all stops of a run are completed before allowing /trip/end.
   * Returns true if safe to end (no stops OR all completed).
   */
  async canEndTrip(runId: string): Promise<boolean> {
    const total = await trackingRepository.countStops(runId);
    if (total === 0) return true; // No stops → no constraint
    return trackingRepository.allStopsCompleted(runId);
  },
};

// ── Helpers ─────────────────────────────────────────────────────────────────

type AlertRow = Awaited<ReturnType<typeof trackingRepository.findRunAlerts>>[number];

function formatAlerts(
  alerts: AlertRow[],
  tripId: string,
  orderByPickupPoint: Map<string, number>
) {
  return alerts.map((a) => ({
    id: a.id,
    tripId,
    alertType: a.alertType,
    pickupPointId: a.pickupPointId,
    pickupPointName: a.pickupPoint.pickupPointName,
    pickupPointNameAr: a.pickupPoint.pickupPointNameAr ?? null,
    order: orderByPickupPoint.get(a.pickupPointId) ?? 0,
    students: a.students.map((as) => ({
      id: as.student.id,
      name: as.student.name,
      parentNum: as.student.parentNum,
    })),
    createdAt: a.createdAt.toISOString(),
  }));
}
