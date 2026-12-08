import type { Server } from "socket.io";
import { RealtimeEvent, RealtimeEventPublisher } from "../core/events/realtime-events";
import { organizationMembersRoom, organizationRoom, parentRoom, sessionRoom } from "./rooms";

/**
 * The Socket.IO implementation of the realtime event publisher (contract v1.3
 * Phase 4). It is the ONLY place that turns business events into socket
 * emits. It keeps no state of its own: rooms live in the Socket.IO adapter
 * (in memory today; the Redis adapter later, see docs/SCALING.md), so the same
 * code works unchanged with several instances.
 *
 * Audience rules:
 * - trip:location, trip:status → organization:{organizationId} + parent:{id}
 *   for the parents resolved with tracking (the event carries them).
 * - student:attendance, transfer:request → parent:{id} only, no Pro check.
 * - session:revoked → disconnects every socket of that token.
 * - disconnectOrganization → disconnects every socket bound to that
 *   organization (its users and drivers), e.g. when it becomes inActive.
 */
export class SocketIoRealtimePublisher implements RealtimeEventPublisher {
  constructor(private readonly io: Server) {}

  wants(): boolean {
    return true;
  }

  publish(events: readonly RealtimeEvent[]): void {
    for (const event of events) {
      try {
        this.emit(event);
      } catch {
        // a transport failure never reaches the business flow
      }
    }
  }

  disconnectOrganization(organizationId: string): void {
    try {
      this.io.in(organizationMembersRoom(organizationId)).disconnectSockets(true);
    } catch {
      // never reaches the business flow
    }
  }

  private emit(event: RealtimeEvent): void {
    switch (event.name) {
      case "trip:location":
      case "trip:status": {
        const rooms = [organizationRoom(event.organizationId), ...event.parentIds.map(parentRoom)];
        this.io.to(rooms).emit(event.name, event.payload);
        return;
      }
      case "student:attendance":
      case "transfer:request": {
        if (event.parentIds.length === 0) return;
        this.io.to(event.parentIds.map(parentRoom)).emit(event.name, event.payload);
        return;
      }
      case "session:revoked": {
        this.io.in(sessionRoom(event.jti)).disconnectSockets(true);
        return;
      }
    }
  }
}
