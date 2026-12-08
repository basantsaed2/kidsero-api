/**
 * Internal realtime event publisher (contract v1.3 Phase 2; Socket.IO is plugged
 * in by Phase 4 through `setRealtimePublisher`).
 *
 * Business code depends on THIS interface only and never imports socket.io:
 * the transport (src/realtime/) is one class behind it, so a second instance or
 * another adapter changes nothing here.
 *
 * Business code calls `publishRealtime()` AFTER its database transaction has
 * committed, never inside it. Publishing is fire-and-forget: it never throws,
 * never awaits network I/O and can never fail or delay the HTTP request.
 *
 * Every event already carries its audience (the organization and the linked
 * parent ids, resolved inside the business transaction) so the transport does
 * not have to query the database again.
 */

/** student:attendance (§0.10 Socket.IO): sent to the parent room without a Pro plan. */
export interface StudentAttendanceEvent {
  name: "student:attendance";
  organizationId: string;
  parentIds: string[];
  payload: {
    studentId: string;
    /** trip_run id (same as the parent app). */
    tripId: string;
    /** trip.id (extension, see docs/SOCKET_EVENTS.md). */
    scheduleId: string;
    rideType: "morning" | "afternoon";
    status: "boarded" | "absent" | "toBeDropped" | "arrivedHome" | "notRiding";
    markedAt: string;
  };
}

/** transfer:request (§0.10 Socket.IO): the §6.3 transfer object, to every linked parent. */
export interface TransferRequestEvent {
  name: "transfer:request";
  parentIds: string[];
  payload: Record<string, unknown>;
}

/**
 * trip:location (§0.10): to the organization room and to the parents of the
 * trip's students who have an active subscription with includesTracking.
 */
export interface TripLocationEvent {
  name: "trip:location";
  organizationId: string;
  parentIds: string[];
  payload: { tripId: string; scheduleId: string; lat: number; lng: number; recordedAt: string };
}

export type PickupPointStatusValue = "pending" | "approaching" | "arrived" | "completed";

/** trip:status (§0.10): same audience as trip:location. */
export interface TripStatusEvent {
  name: "trip:status";
  organizationId: string;
  parentIds: string[];
  payload: {
    /** trip_run id. */
    tripId: string;
    /** trip.id (extension). */
    scheduleId: string;
    tripStatus: "notStarted" | "inProgress" | "finished" | "canceled";
    currentPickupPointId: string | null;
    /** null when the event is not about one stop. */
    pickupPointId: string | null;
    pickupPointStatus: PickupPointStatusValue | null;
  };
}

/** Internal: a token was revoked (logout); its open sockets are disconnected. */
export interface SessionRevokedEvent {
  name: "session:revoked";
  jti: string;
}

export type RealtimeEvent =
  | StudentAttendanceEvent
  | TransferRequestEvent
  | TripLocationEvent
  | TripStatusEvent
  | SessionRevokedEvent;

export interface RealtimeEventPublisher {
  /** Must never throw. */
  publish(events: readonly RealtimeEvent[]): void;
  /**
   * Whether events that need extra queries after the commit (trip:status,
   * trip:location audiences) are worth building. Absent → false, so the no-op
   * publisher (and simple test capture publishers) never trigger those queries.
   */
  wants?(name: RealtimeEvent["name"]): boolean;
  /**
   * Closes every open socket of an organization (its users and its drivers),
   * e.g. when it becomes inActive. Must never throw.
   */
  disconnectOrganization(organizationId: string): void;
}

/** Phase 2 default: nothing is sent. */
export const noopRealtimePublisher: RealtimeEventPublisher = {
  publish() {
    /* no transport (the Socket.IO publisher is installed by src/server.ts) */
  },
  disconnectOrganization() {
    /* nothing is connected */
  },
};

let current: RealtimeEventPublisher = noopRealtimePublisher;

export function setRealtimePublisher(publisher: RealtimeEventPublisher): void {
  current = publisher;
}

export function getRealtimePublisher(): RealtimeEventPublisher {
  return current;
}

/** Disconnects an organization's open sockets. Never throws. */
export function disconnectOrganizationSockets(organizationId: string): void {
  try {
    current.disconnectOrganization(organizationId);
  } catch {
    // never propagate a transport failure to the business flow
  }
}

/** True when the current publisher wants this event (never throws). */
export function realtimeWants(name: RealtimeEvent["name"]): boolean {
  try {
    return current.wants?.(name) ?? false;
  } catch {
    return false;
  }
}

/** Call only after the commit. Swallows every error (a socket failure never fails a request). */
export function publishRealtime(events: readonly RealtimeEvent[]): void {
  if (events.length === 0) return;
  try {
    current.publish(events);
  } catch {
    // never propagate a transport failure to the business flow
  }
}
