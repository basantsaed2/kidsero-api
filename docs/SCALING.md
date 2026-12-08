# Scaling to more than one server instance

Today the API runs as **one instance** (`SOCKET_ADAPTER=memory`). This file lists every place that assumes a
single process, what has to change before a second instance is started, and which background jobs are already
safe to run on several instances at once. Nothing here adds Redis yet.

## 1. Checklist before starting a second instance

| # | Area | Single-instance assumption today | Change needed |
| --- | --- | --- | --- |
| 1 | Socket.IO rooms | In-memory adapter: an event emitted on instance A reaches only sockets connected to A. | Implement `SOCKET_ADAPTER=redis` with `@socket.io/redis-adapter` in `src/realtime/socket-server.ts` (the only file that creates the server). Business code and `SocketIoRealtimePublisher` stay unchanged: `io.to(rooms).emit` and `disconnectSockets` work across instances through the adapter. |
| 2 | Socket.IO transport | Clients may fall back to HTTP long-polling, which needs every request of one session on the same instance. | Sticky sessions on the load balancer (cookie or IP hash), **or** force `transports: ["websocket"]` on every client (the apps already use websocket in our docs). |
| 3 | Rate limits | `express-rate-limit` memory store: `loginRateLimiter` (10 / 15 min per IP), the `/api` limiter (300 / 15 min), the Paymob callback limiter (600 / min). With N instances a client gets N times the limit. | Move all three to a shared store (`rate-limit-redis`, or a MySQL-backed store). Keep `TRUST_PROXY` set so the client IP is the real one behind the load balancer. |
| 4 | Uploaded files | `uploads/` on the local disk (`src/core/utils/file-storage.ts`) and served by `express.static`. A file written by A is missing on B. | Shared storage (S3-compatible bucket or a shared volume) behind `fileStorage`; keep the public URL format. |
| 5 | Idempotency in-flight check | The "still in flight → 409" check is a per-process `Set`. | Nothing blocks a double execution: the unique `(scope, key)` index is inserted in the business transaction, so the second instance gets `409` and a retry replays. Optional: a shared in-flight marker for faster `409`s. |
| 6 | Push configuration | An instance without Firebase credentials marks every `pending` delivery `skipped` ("push disabled"). | All instances must share the same `FIREBASE_*` / `FCM_*` settings. Mixed configuration would skip deliveries another instance could send. |
| 7 | Socket handshake rate limit | `HandshakeLimiter` (`src/realtime/handshake-limiter.ts`): 30 attempts / min per IP, in memory per instance (each handshake reads the account from MySQL, like HTTP). With N instances a client gets N times the limit. | Move it to the shared store of row 3 together with the HTTP limiters. |
| 9 | Organization deactivation disconnect | `RealtimeEventPublisher.disconnectOrganization(id)` → `io.in("org-members:{id}").disconnectSockets(true)` reaches only sockets of the local instance with the memory adapter. | Works across instances once the Redis adapter of row 1 is in place (`disconnectSockets` is broadcast through the adapter). No business code change. |
| 10 | Open sockets per user (5) | `enforceSocketCap` uses `io.in("user:{panel}:{id}").fetchSockets()` and disconnects the oldest; with the memory adapter it sees only local sockets, so a user could hold 5 per instance. | With the Redis adapter `fetchSockets()` returns remote sockets too (with their `data.connectedAt`) and `disconnect()` on a remote socket is forwarded; no code change. Remote `fetchSockets` has a request timeout; the cap is best effort and never blocks a connection. |
| 8 | Config | `SOCKET_ADAPTER` accepts only `memory`; any other value stops the server at startup on purpose. | Add the new adapter value together with row 1. |

Per-connection state that is fine as it is: `socket.data` (user, location rate-limit window, token expiry
timer, connection time for the per-user cap). There are no global maps of users, rooms or locations, and the last driver location is not stored.

## 2. Background jobs on two instances at once

| Job | Where | Safe on 2+ instances? | Why |
| --- | --- | --- | --- |
| Push worker (outbox) | `PushDispatcher` (`src/services/notifications/push-dispatcher.ts`), interval + kick | **Yes** (fixed in Phase 4) | Each row is claimed with a conditional `updateMany` (`pending|failed` → `sending`), so two instances never claim the same row. A row whose 2-minute lease expired is requeued; the outcome update is now fenced by the run's own lease end (`status = sending AND nextAttemptAt = leaseEnd`), so a slow instance can no longer overwrite the outcome of the instance that re-claimed the row. A row can still be **sent twice** if one batch takes longer than 2 minutes (accepted: the lease is far longer than an FCM batch). |
| Stuck-lease requeue | same | Yes | Conditional `updateMany` on `sending AND nextAttemptAt <= now`. |
| Daily cleanup: revoked tokens | `authRepository.cleanupExpiredRevokedTokens` | Yes | `deleteMany` of rows past `expiresAt`; running it twice deletes nothing more. |
| Daily cleanup: push deliveries (30 days) | `cleanupOldPushDeliveries` | Yes | Idempotent `deleteMany`. |
| Daily cleanup: idempotency keys (24 h) | `cleanupExpiredIdempotencyKeys` | Yes | Idempotent `deleteMany` on `expiresAt`. A request can no longer use an expired key. |
| Lazy run generation (unlimited repeating trips) | driver app, parent home, trip create/update | Yes | `createMany … skipDuplicates` with the unique index `trip_runs (trip_id, date)`; the stop snapshot uses `skipDuplicates` with unique `(run_id, pickup_point_id)` and `(run_id, order)`. |
| Paymob callbacks | `src/webhooks/payments.routes.ts` | Yes | Idempotent on the unique `payments.paymob_transaction_id` and conditional status updates. |
| Money movements (`/pay`, payouts, wallet charge, subscribe) | services | Yes | One transaction with conditional updates and row locks; nothing in process memory. |

No job needed a MySQL advisory lock (`GET_LOCK`): every one is either claim-based or idempotent. If a future
job is neither (for example a job that sends one daily email), run it inside
`SELECT GET_LOCK('kidsero:<job>', 0)` on a single pinned connection (an interactive transaction) and skip the
run when the lock is not obtained.

## 3. Tests that cover this

- `test/modules/parents/push.test.ts`: two concurrent dispatch runs claim each row once; a run that outlived
  its lease cannot overwrite the outcome of the run that re-claimed the row; expired leases are requeued.
- `test/realtime/socket-server.test.ts`: `SOCKET_ADAPTER` other than `memory` stops the process at startup;
  the publisher keeps no state (rooms only).
