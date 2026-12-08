/**
 * Socket.IO server (contract v1.3 §0.10), attached to the HTTP server at
 * path /socket.io. Transport only: authentication reuses the HTTP rules
 * (verifyAccessToken) and location:update is handled by the business service
 * (acceptLocationUpdate); events go out through SocketIoRealtimePublisher.
 *
 * Stateless apart from per-connection data (socket.data): no global maps of
 * users, rooms or locations.
 */
import type { IncomingMessage, Server as HttpServer } from "node:http";
import { Server, Socket } from "socket.io";
import { AuthenticatedUser, verifyAccessToken } from "../core/middlewares/auth.middleware";
import { AppError } from "../core/errors/app-error";
import { hasPermission } from "../core/middlewares/permissions.middleware";
import { acceptLocationUpdate, LocationAck } from "../modules/realtime/trip-realtime.service";
import { HandshakeLimiter } from "./handshake-limiter";
import { organizationMembersRoom, organizationRoom, parentRoom, sessionRoom, userRoom } from "./rooms";
import { SocketIoRealtimePublisher } from "./socket-io-publisher";

export const SOCKET_PATH = "/socket.io";
export const LOCATION_MIN_INTERVAL_MS = 1000;
export const TOO_MANY_LOCATIONS_MESSAGE = "Too many location updates";
export const DRIVERS_ONLY_MESSAGE = "Only drivers and coordinators can send locations";
export const PANEL_NOT_ALLOWED_MESSAGE = "This account cannot use live tracking";
export const TOO_MANY_HANDSHAKES_MESSAGE = "Too many connection attempts, please try again later";
/** Handshake attempts per client IP per window (every attempt counts, also rejected ones). */
export const HANDSHAKE_LIMIT = 30;
export const HANDSHAKE_WINDOW_MS = 60_000;
/** Open sockets per account; the oldest ones are disconnected above it. */
export const MAX_SOCKETS_PER_USER = 5;
const MISSING_TOKEN_MESSAGE = "Missing or invalid authorization token";
/** setTimeout limit (~24.8 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

interface SocketData {
  user: AuthenticatedUser;
  lastLocationAt: number;
  expiryTimer: NodeJS.Timeout | null;
  connectedAt: number;
  /** Tie-breaker for sockets opened in the same millisecond. */
  seq: number;
}

type AppSocket = Socket<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>;

export interface RealtimeServerOptions {
  corsOrigins?: string[];
  /** Injected in tests; defaults to the HTTP token rules. */
  verifyToken?: (token: string) => Promise<AuthenticatedUser>;
  /** Injected in tests; defaults to the business location service. */
  acceptLocation?: (user: AuthenticatedUser, input: unknown) => Promise<LocationAck>;
  locationMinIntervalMs?: number;
  now?: () => number;
  /** Client IP of a handshake; src/server.ts passes the Express rule (TRUST_PROXY). */
  getClientIp?: (req: IncomingMessage) => string;
  handshakeLimit?: number;
  handshakeWindowMs?: number;
  maxSocketsPerUser?: number;
}

export interface RealtimeServer {
  io: Server;
  publisher: SocketIoRealtimePublisher;
  /** Disconnects every socket and closes the HTTP server too. */
  close(): Promise<void>;
}

function tokenFrom(auth: unknown): string | null {
  if (!auth || typeof auth !== "object") return null;
  const raw = (auth as { token?: unknown }).token;
  if (typeof raw !== "string") return null;
  const token = raw.startsWith("Bearer ") ? raw.slice(7).trim() : raw.trim();
  return token.length > 0 ? token : null;
}

/** Handshake error the client receives as connect_error (err.message, err.data.status). */
function handshakeError(message: string, status: number): Error {
  return Object.assign(new Error(message), { data: { status, message } });
}

export function createRealtimeServer(httpServer: HttpServer, opts: RealtimeServerOptions = {}): RealtimeServer {
  const verifyToken = opts.verifyToken ?? verifyAccessToken;
  const acceptLocation = opts.acceptLocation ?? acceptLocationUpdate;
  const minInterval = opts.locationMinIntervalMs ?? LOCATION_MIN_INTERVAL_MS;
  const now = opts.now ?? Date.now;
  const origins = opts.corsOrigins ?? [];
  const getClientIp = opts.getClientIp ?? ((req: IncomingMessage) => req.socket.remoteAddress ?? "unknown");
  const limiter = new HandshakeLimiter(
    opts.handshakeLimit ?? HANDSHAKE_LIMIT,
    opts.handshakeWindowMs ?? HANDSHAKE_WINDOW_MS,
    now
  );
  const maxSockets = opts.maxSocketsPerUser ?? MAX_SOCKETS_PER_USER;
  let seq = 0;

  const io = new Server(httpServer, {
    path: SOCKET_PATH,
    serveClient: false,
    cors: { origin: origins.length === 0 ? true : origins },
    // location:update payloads are tiny.
    maxHttpBufferSize: 16 * 1024,
  });

  // Handshake: the same rules as the HTTP auth. Invalid → connect_error, no connection.
  io.use((socket, next) => {
    // Per-IP handshake limit, before any token or database work.
    if (!limiter.take(getClientIp(socket.request))) {
      return next(handshakeError(TOO_MANY_HANDSHAKES_MESSAGE, 429));
    }
    const token = tokenFrom(socket.handshake.auth);
    if (!token) return next(handshakeError(MISSING_TOKEN_MESSAGE, 401));
    verifyToken(token)
      .then((user) => {
        if (user.panel !== "organization" && user.panel !== "parent" && user.panel !== "driver") {
          return next(handshakeError(PANEL_NOT_ALLOWED_MESSAGE, 403));
        }
        const data = socket.data as SocketData;
        data.user = user;
        data.lastLocationAt = Number.NEGATIVE_INFINITY;
        data.expiryTimer = null;
        data.connectedAt = now();
        data.seq = ++seq;
        next();
      })
      .catch((err: unknown) => {
        const status = err instanceof AppError ? err.statusCode : 401;
        const message = err instanceof AppError ? err.message : "Invalid or expired token";
        next(handshakeError(message, status));
      });
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as unknown as AppSocket;
    const { user } = socket.data;

    // Rooms from the token (§0.10). Drivers and coordinators get no public room.
    // An organization user joins organization:{id} only with the HTTP rule of
    // can("trips","view") (owner or the permission); others connect but get nothing.
    const rooms = [sessionRoom(user.jti), userRoom(user.panel, user.id)];
    if (user.organizationId) rooms.push(organizationMembersRoom(user.organizationId));
    if (user.panel === "organization" && user.organizationId && hasPermission(user, "trips", "view")) {
      rooms.push(organizationRoom(user.organizationId));
    }
    if (user.panel === "parent") rooms.push(parentRoom(user.id));
    void socket.join(rooms);
    void enforceSocketCap(user);

    // The connection ends when the token expires.
    if (user.exp) {
      const ms = user.exp * 1000 - Date.now();
      if (ms <= 0) {
        socket.disconnect(true);
        return;
      }
      socket.data.expiryTimer = setTimeout(() => socket.disconnect(true), Math.min(ms, MAX_TIMER_MS));
      socket.data.expiryTimer.unref();
    }
    socket.on("disconnect", () => {
      if (socket.data.expiryTimer) clearTimeout(socket.data.expiryTimer);
    });

    (socket as unknown as Socket).on("location:update", (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (a: LocationAck) => void) : () => undefined;
      if (user.panel !== "driver") {
        reply({ ok: false, message: DRIVERS_ONLY_MESSAGE });
        return;
      }
      // Per-connection rate limit: extra events inside the window are dropped.
      const at = now();
      if (at - socket.data.lastLocationAt < minInterval) {
        reply({ ok: false, message: TOO_MANY_LOCATIONS_MESSAGE });
        return;
      }
      socket.data.lastLocationAt = at;
      acceptLocation(user, payload)
        .then(reply)
        .catch(() => reply({ ok: false, message: "Location could not be processed" }));
    });
  });

  /**
   * At most maxSockets open sockets per account: the oldest ones are
   * disconnected. Uses the adapter (fetchSockets), so it keeps no state of its
   * own and works across instances with a shared adapter.
   */
  async function enforceSocketCap(user: AuthenticatedUser): Promise<void> {
    try {
      const sockets = await io.in(userRoom(user.panel, user.id)).fetchSockets();
      const excess = sockets.length - maxSockets;
      if (excess <= 0) return;
      const order = (d: Partial<SocketData>) => [d.connectedAt ?? 0, d.seq ?? 0] as const;
      sockets
        .sort((a, b) => {
          const [ta, sa] = order(a.data as Partial<SocketData>);
          const [tb, sb] = order(b.data as Partial<SocketData>);
          return ta - tb || sa - sb;
        })
        .slice(0, excess)
        .forEach((s) => s.disconnect(true));
    } catch {
      // the cap is best effort; it never breaks a connection
    }
  }

  return {
    io,
    publisher: new SocketIoRealtimePublisher(io),
    close: () =>
      new Promise<void>((resolve) => {
        io.close(() => resolve());
      }),
  };
}
