# Socket.IO Events — Live Tracking (contract v1.3 §0.10)

For the driver app, the parent app and the organization dashboard.

## 1. Connecting

- Same host as the API, path **`/socket.io`** (Socket.IO v4 client; the server is `socket.io@4.8.4`).
- Send the access token you use for HTTP in the handshake:

```js
import { io } from "socket.io-client";

const socket = io("https://api.example.com", {
  path: "/socket.io",
  transports: ["websocket"],
  auth: { token: accessToken }, // "Bearer <token>" is accepted too
});

socket.on("connect_error", (err) => {
  // err.message, err.data.status (401 or 403). Do not retry with the same token on 401.
});
```

- The token is checked with the **same rules as HTTP**: signature and expiry, logged-out (revoked) token,
  the account still exists, and its organization is active. A bad token never connects (`connect_error`).
- Allowed tokens: organization users, parents, drivers and coordinators.
  Super admin and financial department tokens get `403 "This account cannot use live tracking"`.
- The connection is closed by the server when the token expires and when that token logs out
  (`disconnect` with reason `"io server disconnect"`). Log in again, then reconnect with the new token.
- When an organization becomes `inActive`, every open socket of that organization (its users and its
  drivers/coordinators) is closed the same way; reconnecting then fails with `401`.
- **At most 5 open sockets per account.** A 6th connection of the same account closes the **oldest** one
  (`"io server disconnect"`). One socket per app session is enough.
- **Handshake limit:** at most 30 connection attempts per minute per IP (every attempt counts, also rejected
  ones). Above it: `connect_error` `429` — wait before retrying (use a back-off, not a tight loop).

| Messages on `connect_error` | Status |
| --- | --- |
| `Missing or invalid authorization token` | 401 |
| `Invalid or expired token` | 401 |
| `Token has been invalidated` | 401 |
| `Organization account is inactive` / `... no longer exists` | 401 |
| `This account cannot use live tracking` | 403 |
| `Too many connection attempts, please try again later` | 429 |

## 2. Rooms (joined automatically from the token)

| Token | Receives |
| --- | --- |
| Organization owner, or admin whose role has `trips` `view` | every `trip:location` and `trip:status` of its organization |
| Organization admin without `trips` `view` | nothing (connects, but receives no events) |
| Parent | `trip:location` / `trip:status` for trips of its children **only with an active plan that includes tracking**; `student:attendance` and `transfer:request` always |
| Driver or coordinator | nothing (sends `location:update`) |

Nobody ever receives another organization's or another child's events.

## 3. `tripId` and `scheduleId`

In every trip event `tripId` is the **trip run id** (the same id as the driver app, `GET /api/parents/home`
and `GET /api/parents/notifications`). The extra key `scheduleId` is the trip (schedule) id from the
organization's `/trips` resource (extension, not in contract v1.3).

## 4. Driver → server: `location:update`

Send while the trip is `inProgress`, whenever the device location changes, **at most once per second**:

```js
socket.emit("location:update", { tripId: runId, lat: 30.0561, lng: 31.3301 }, (ack) => {
  // { ok: true }  or  { ok: false, message: "..." }
});
```

| `ack.message` | Meaning |
| --- | --- |
| `Only drivers and coordinators can send locations` | wrong token type |
| `Too many location updates` | more than one event in one second on this connection; dropped |
| `lat must be between -90 and 90`, `lng must be between -180 and 180`, ... | invalid body (exactly the keys `tripId`, `lat`, `lng`) |
| `Trip not found` | not a trip of this driver or coordinator |
| `Trip is not in progress` | not started yet, finished or canceled |

The server does not store the location.

## 5. Server → client events

### `trip:location`

```json
{ "tripId": "run-uuid", "scheduleId": "trip-uuid", "lat": 30.0561, "lng": 31.3301, "recordedAt": "2026-12-07T05:21:00.000Z" }
```

### `trip:status`

Sent after a successful trip start, trip end, pickup arrive, pickup complete, morning boarding save and
arrived-home save.

```json
{
  "tripId": "run-uuid",
  "scheduleId": "trip-uuid",
  "tripStatus": "inProgress",
  "currentPickupPointId": "p2",
  "pickupPointId": "p2",
  "pickupPointStatus": "arrived"
}
```

| Action | `pickupPointId` | `pickupPointStatus` |
| --- | --- | --- |
| Morning trip start | stop 1 | `approaching` |
| Afternoon trip start | `null` | `null` |
| Arrive at a stop | that stop | `arrived` |
| Complete a stop | that stop | `completed` |
| Morning boarding save | that stop | `arrived` |
| Arrived-home save | `null` | `null` |
| Trip end | `null` | `null` |

`tripStatus` and `currentPickupPointId` (the stop the bus is heading to or standing at, `null` when there is
none) are read from the database after the change is saved. Use `trip:status` to refresh the stop list; no
polling is needed for these changes.

### `student:attendance` (parents, no plan needed)

```json
{ "studentId": "s1", "tripId": "run-uuid", "scheduleId": "trip-uuid", "rideType": "morning", "status": "absent", "markedAt": "2026-12-07T05:20:00.000Z" }
```

`status`: `boarded`, `absent`, `toBeDropped`, `arrivedHome`, `notRiding`. Sent when a boarding list, an
afternoon start list or an arrived-home call changes that child.

### `transfer:request` (parents, no plan needed)

The transfer request object of §6.3 (same as `GET /api/parents/transfer-requests`).

## 6. Delivery notes

- Events are sent only **after** the change is saved; a socket problem never fails or slows the HTTP call.
- Delivery is best effort (no replay after a reconnect). After reconnecting, reload the screen state over
  HTTP (`/trips/{id}/track`, `/api/parents/home`), then rely on the events again.
- Events can arrive in a different order than the HTTP calls when they are very close together; trust
  `tripStatus` and `currentPickupPointId` of the latest event, or reload over HTTP.
