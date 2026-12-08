/**
 * Live tracking events (contract v1.3 §0.10): trip:status and trip:location.
 *
 * Business code only. It talks to the transport through the realtime event
 * publisher (src/core/events/realtime-events.ts) and never imports socket.io.
 *
 * Both events go to the organization room and to the parents of the trip's
 * students who currently have an active subscription with includesTracking.
 * The audience is resolved AFTER the commit, in the background: nothing here
 * can fail or delay the HTTP request that caused the event.
 */
import {
  PickupPointStatusValue,
  publishRealtime,
  realtimeWants,
} from "../../core/events/realtime-events";
import { getTodayDate } from "../trips/trip-dates";
import { tripRealtimeRepository } from "./trip-realtime.repository";
import { locationUpdateSchema } from "./trip-realtime.schema";

export const LOCATION_NOT_FOUND_MESSAGE = "Trip not found";
export const LOCATION_NOT_IN_PROGRESS_MESSAGE = "Trip is not in progress";

export type LocationAck = { ok: true } | { ok: false; message: string };

/** The stop an event is about, or null (afternoon start, trip end, arrived-home). */
export type TripStatusStop = { pickupPointId: string; pickupPointStatus: PickupPointStatusValue } | null;

/** Runs a background task; every error is swallowed (realtime never breaks a request). */
function background(task: () => Promise<void>): void {
  void task().catch(() => undefined);
}

/**
 * trip:status after a successful start, end, arrive, complete, boarding save or
 * arrived-home save. Call only after the commit. tripStatus and
 * currentPickupPointId are read from the database, so the event always shows
 * the committed state.
 */
export function publishTripStatus(runId: string, stop: TripStatusStop): void {
  if (!realtimeWants("trip:status")) return;
  background(async () => {
    const run = await tripRealtimeRepository.findRun(runId);
    if (!run) return;
    const [current, parentIds] = await Promise.all([
      tripRealtimeRepository.findCurrentStop(runId),
      tripRealtimeRepository.findTrackingParentIds(run.tripId, run.organizationId, getTodayDate()),
    ]);
    publishRealtime([
      {
        name: "trip:status",
        organizationId: run.organizationId,
        parentIds,
        payload: {
          tripId: run.id,
          scheduleId: run.tripId,
          tripStatus: run.status,
          currentPickupPointId: current?.pickupPointId ?? null,
          pickupPointId: stop?.pickupPointId ?? null,
          pickupPointStatus: stop?.pickupPointStatus ?? null,
        },
      },
    ]);
  });
}

/**
 * location:update from a driver or coordinator socket. The acknowledgement
 * only depends on validation and on the trip (assigned to the caller and
 * inProgress); trip:location is then sent in the background. The location is
 * not stored.
 */
export async function acceptLocationUpdate(
  user: { id: string; organizationId: string | null },
  input: unknown
): Promise<LocationAck> {
  const parsed = locationUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid location" };
  }
  if (!user.organizationId) return { ok: false, message: LOCATION_NOT_FOUND_MESSAGE };

  const { tripId, lat, lng } = parsed.data;
  const run = await tripRealtimeRepository.findRunForLocation(tripId, user.id, user.organizationId);
  if (!run) return { ok: false, message: LOCATION_NOT_FOUND_MESSAGE };
  if (run.status !== "inProgress") return { ok: false, message: LOCATION_NOT_IN_PROGRESS_MESSAGE };

  const recordedAt = new Date().toISOString();
  if (realtimeWants("trip:location")) {
    background(async () => {
      const parentIds = await tripRealtimeRepository.findTrackingParentIds(run.tripId, run.organizationId, getTodayDate());
      publishRealtime([
        {
          name: "trip:location",
          organizationId: run.organizationId,
          parentIds,
          payload: { tripId: run.id, scheduleId: run.tripId, lat, lng, recordedAt },
        },
      ]);
    });
  }
  return { ok: true };
}
