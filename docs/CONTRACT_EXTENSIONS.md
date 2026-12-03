# Contract Extensions — Parent Push Notifications (FCM)

**Not in contract v2.** Everything in this file is an addition on top of contract v2.
No contract v2 path, response shape or status code changed: every new key is optional,
and an app that never sends them behaves exactly as before.

In `docs/openapi.json` every extension is marked `x-extension: true` with the description
"Not in contract v2".

---

## 1. Endpoints and keys

### 1.1 `POST /api/parents/login` and `POST /api/parents/signup`: optional device keys

| Key | Type | Rule |
| --- | --- | --- |
| `fcmToken` | string, 1–512 chars | Optional. The FCM registration token of this phone. |
| `platform` | `"android"` \| `"ios"` | **Required when `fcmToken` is sent**, otherwise `400` with `errors[].field = "platform"`. |
| `language` | `"ar"` \| `"en"` | Optional, default `"ar"`. Language of the push text. |

- The body is validated before anything is checked or created, so a bad device key
  never creates a parent or a session.
- **login**: the device is registered only after the phone and password are verified.
  A failed login (generic `401`) registers nothing. The rate limit is unchanged.
- **signup**: the device is registered inside the same transaction that creates the
  parent and links the children. An unknown student code (`400`) or a duplicate phone
  (`409`) leaves no parent and no device behind.
- If the device row cannot be written (database hiccup), the error is logged with a
  masked token and the login/signup response is still returned.
- The response is unchanged: `{ "message": "success", "data": { "user": {...}, "token": "..." } }`.

```json
POST /api/parents/login
{ "phone": "+201222222222", "password": "123456",
  "fcmToken": "dGhpcyBpcyBhbiBGQ00gdG9rZW4...", "platform": "android", "language": "ar" }
```

### 1.2 `PUT /api/parents/devices` (new, parent JWT)

Registers or refreshes this phone's token. It is an upsert by token:

- a new token is created for the calling parent;
- an existing token is refreshed (`lastSeenAt`) and **moved to the calling parent**
  (one phone receives the pushes of one account: the last one that logged in or
  registered the token);
- `language` defaults to `ar` on create; when omitted on update the stored language is kept.

```json
PUT /api/parents/devices
Authorization: Bearer <parent token>
{ "token": "dGhpcyBpcyBhbiBGQ00gdG9rZW4...", "platform": "ios", "language": "en" }
```

| Status | When |
| --- | --- |
| `200` | `{ "message": "success", "data": {} }` |
| `400` | missing/invalid `token`, `platform` or `language` |
| `401` / `403` | no token, revoked token, or not a parent token |

### 1.3 `POST /api/parents/logout`: optional `fcmToken`

The body is still optional. `{ "fcmToken": "..." }` deletes that device **of the calling
parent only** (a token that belongs to another parent is left alone), then the JWT is
revoked as before. The response is unchanged (`200`, `data: {}`).

---

## 2. Mobile flow

1. On app start, get the FCM token from Firebase (`FirebaseMessaging.getToken()`).
   On iOS, ask for notification permission first.
2. Send it with **login** or **signup** (`fcmToken`, `platform`, `language`).
3. When Firebase rotates the token (`onTokenRefresh`) or the user changes the app
   language, call **`PUT /api/parents/devices`** with the new token / language.
   Calling it on every app start is also fine (idempotent).
4. On **logout**, send `{ "fcmToken": "<current token>" }` so this phone stops getting
   pushes, then delete the local JWT.
5. On a push, use `data` to refresh the screen: `GET /api/parents/home` (live trip) and
   `GET /api/parents/notifications`. The push is a hint; the API stays the source of truth.

---

## 3. Push payload

One push per stored `parent_notifications` row and per device of that parent.

### 3.1 `data` (always present, every value is a string)

| Key | Meaning |
| --- | --- |
| `notificationId` | `id` of the row in `GET /api/parents/notifications` |
| `alertType` | `driverComing` \| `arrived` \| `stopUpdated` |
| `studentId` | the child |
| `tripId` | the **trip run id** (same as `GET /home` trip `id` and notifications `tripId`) |
| `pickupPointId` | same as the notification's `pickupPointId` |
| `createdAt` | ISO 8601 UTC, e.g. `2026-12-01T05:22:00.000Z` |

### 3.2 Visible vs silent

| `alertType` | Kind | Android | iOS (APNs) |
| --- | --- | --- | --- |
| `driverComing` | visible: `notification.title` / `notification.body` | `priority: high`, `sound: default` | `apns-push-type: alert`, `apns-priority: 10`, `aps.sound: default` |
| `arrived` | visible | same as above | same as above |
| `stopUpdated` | **silent, data-only** (no `notification` block) | `priority: high` | `apns-push-type: background`, `apns-priority: 5`, `aps.content-available: 1` |

For `stopUpdated` the app should refresh the trip screen without showing anything.
iOS may delay or drop background pushes (Low Power Mode, app force-quit), so the app
must also refresh on open.

### 3.3 Text templates (by device `language`, default `ar`)

`{child}` is the student's name; `{stop}` is the child's **own** stop name
(`pickupPointNameAr` in Arabic when set, otherwise `pickupPointName`).

| `alertType` | Language | Title | Body |
| --- | --- | --- | --- |
| `driverComing` | ar | الحافلة في الطريق | الحافلة في طريقها إلى محطة {child}: {stop} |
| `driverComing` | en | Bus on the way | The bus is on its way to {child}'s stop: {stop} |
| `arrived` | ar | وصلت الحافلة | الحافلة الآن في محطة {child}: {stop} |
| `arrived` | en | Bus has arrived | The bus is now at {child}'s stop: {stop} |

The templates live in `src/config/push-messages.ts`.

### 3.4 Example (visible)

```json
{
  "token": "<device token>",
  "notification": { "title": "Bus on the way", "body": "The bus is on its way to Ahmed's stop: Main Street" },
  "data": {
    "notificationId": "8f6c…", "alertType": "driverComing", "studentId": "2b1e…",
    "tripId": "c41d…", "pickupPointId": "77aa…", "createdAt": "2026-12-01T05:22:00.000Z"
  },
  "android": { "priority": "high", "notification": { "sound": "default" } },
  "apns": { "headers": { "apns-push-type": "alert", "apns-priority": "10" },
            "payload": { "aps": { "sound": "default" } } }
}
```

---

## 4. Delivery guarantees (server side)

- A delivery row (`parent_push_deliveries`) is created in the **same transaction** as the
  notification, one per device token. A rolled-back or retried (`409`) check-in creates none.
- Sending happens after the commit and from a background worker
  (`PUSH_WORKER_INTERVAL_MS`). A push failure never fails start / arrive / complete.
- At most once per delivery row under concurrent workers (conditional claim).
  A row stuck in `sending` for more than 2 minutes is retried, so a crash mid-send can
  in rare cases deliver twice: dedupe on `data.notificationId` in the app.
- Invalid / unregistered tokens are deleted. Transient errors are retried with backoff up
  to `PUSH_MAX_ATTEMPTS`.
