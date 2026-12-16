# Contract Extensions — Parent Push Notifications (FCM), Payments, Organization Self-Service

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
| `alertType` | `driverComing` \| `arrived` \| `stopUpdated` \| `absent` \| `arrivedHome` \| `transferRequest` (v1.3) |
| `studentId` | the child |
| `tripId` | the **trip run id** (same as `GET /home` trip `id` and notifications `tripId`); `""` for a transfer |
| `pickupPointId` | same as the notification's `pickupPointId`; `""` when null |
| `referenceId` | the transfer request id for `transferRequest`, otherwise `""` (v1.3) |
| `createdAt` | ISO 8601 UTC, e.g. `2026-12-01T05:22:00.000Z` |

### 3.2 Visible vs silent

| `alertType` | Kind | Android | iOS (APNs) |
| --- | --- | --- | --- |
| `driverComing` | visible: `notification.title` / `notification.body` | `priority: high`, `sound: default` | `apns-push-type: alert`, `apns-priority: 10`, `aps.sound: default` |
| `arrived` | visible | same as above | same as above |
| `absent`, `arrivedHome`, `transferRequest` (v1.3) | visible | same as above | same as above |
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
| `absent` | ar | لم يركب الحافلة | تم تسجيل {child} غائبًا عن هذه الرحلة |
| `absent` | en | Not on the bus | {child} was marked absent for this trip |
| `arrivedHome` | ar | وصل إلى المنزل | وصل {child} إلى المنزل |
| `arrivedHome` | en | Arrived home | {child} has arrived home |
| `transferRequest` | ar | طلب نقل | تطلب {organization} نقل {child} إليها. افتح التطبيق للموافقة أو الرفض |
| `transferRequest` | en | Transfer request | {organization} asked to transfer {child}. Open the app to accept or reject |

`{organization}` is the requesting organization (`nameAr` in Arabic when set).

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

---

## 5. Payments (contract v1.4 §11.5 and extensions)

Since contract v1.4 a parent plan is paid with `POST /api/parents/subscribe { parentPlanId, paymentMethodId, receipt }`
(see the contract), and the gateway keys are saved per payment method by the super admin. What is left here is
not in the contract: the wallet charge payment, the payment status endpoint and the additive `checkout` object.
They are marked `x-extension: true` in `docs/openapi.json`.

### 5.1 `POST /api/parents/subscribe` with an integration method: additive `checkout`

The §11.5 response (`subscription: null`, `status: "processing"`) gains
`checkout: { paymentMethodId, publicKey, integrationId, environment, clientSecret, checkoutUrl }`.
Open Paymob Unified Checkout with `publicKey` + `clientSecret` (SDK) or `checkoutUrl` (web view). The plan
starts when the verified callback arrives; poll `GET /api/parents/subscription` (or `GET /payments/{id}`).
A manual method has no `checkout`: the payment stays `pending` until the super admin approves it.

### 5.2 `POST /api/parents/payments` (parent JWT) → `201`: wallet charges only

Body (strict): `{ "purpose": "wallet", "studentId": "<linked child id>", "amount": 150.5 }`.
`purpose: "subscription"` → `400` (use `/subscribe`).

Response `data`: the payment (`id`, `paymentReference` (= `id`), `purpose`, `parentPlanId`, `studentId`,
`amount`, `currency` `EGP`, `status` `processing`, `claimed`, `paymentMethodId`, `createdAt`, `paidAt`) plus
`checkout` as above.

Order of errors: `403 "Pro plan required"`, `404` child not linked, `409 "No payment gateway is configured"`
(the gateway is the default active integration method, else the only active one), `502` gateway unreachable
(payment marked `failed`).

### 5.3 `GET /api/parents/payments/{id}` (parent JWT) → `200`

The caller's own payment, a wallet charge or a plan payment from `/subscribe` (same object, without `checkout`).
It also returns `paymentMethod: { id, name, type }`, `rejectReason` (null unless `rejected`) and `decidedAt`
(when a super admin approved or rejected it). Another parent's or an unknown id → `404`.

### 5.4 Callback and wallet flow

The gateway calls `POST /api/payments/callback` (contract v1.4; the older `/api/payments/paymob/processed` stays
as an alias). Not called by the app.

1. `POST /api/parents/payments` → keep `id`, open the checkout.
2. Poll `GET /api/parents/payments/{id}` until `status` is `paid` (a declined attempt becomes `failed`; a retry
   on the same checkout can still succeed).
3. `POST /api/parents/wallet/charge { studentId, amount, paymentReference: id }` (§9.2; amount and student must
   match; a payment is used once → `409`).

### 5.5 Idempotency-Key header

`POST /api/financial/pay` requires `Idempotency-Key` (8–128 of `[A-Za-z0-9_.:-]`, else `400`). It is optional on
`POST /api/parents/wallet/charge`, `POST /api/financial/payouts` and
`POST /api/organization/financial-departments/{id}/payouts`. Same key + same body → the stored response with the
same status and the header `Idempotent-Replay: true`; same key + another body → `422`; the first request still
running → `409`. Keys are scoped to the panel and the caller and expire after 24 h. Retry a network failure with
the SAME key.

## 6. Organization profile and account self-service (organization panel)

Contract §2.11 defines only `GET /api/organization/profile`. These three operations are additions (`x-extension: true`);
no existing path, shape or status code changed. Every query is scoped by the token (`organizationId`, and the admin
id for a sub-admin); no id is ever read from the body. No `can()` permission is needed.

### 6.1 `PUT /api/organization/profile` (organization owner token only) → `200`

- A sub-admin token gets `403 "Only the organization owner can edit the profile"`, whatever the body.
- All optional: `name`, `nameAr`, `phone`, `address`, `addressAr`, `logo`, `password` (+ `currentPassword`).
- `logo` is a FileUpload (§0.6): omitted or `null` keeps the current logo; a FileUpload replaces it, and the old
  file is deleted only after the save succeeded (a failed save removes the new file instead).
- Not editable here → `400` with `errors[].field` = the key: `email`, `status`, `planId`, `cityId`, `countryId`,
  `orgTypeId`, `orgCollectCash`, `cuttingDate`, `dueDuration`, `collectDate`. Unknown keys → `400`.
  The owner's login email is changed with `PUT /api/organization/account`.
- Response: the updated profile, the same object as `GET /profile`. Never a password.

### 6.2 `GET` and `PUT /api/organization/account` (any organization user) → `200`

The logged-in user's OWN login account only.

```json
{ "id": "adm-1", "name": "Sara Ahmed", "email": "sara@school.com", "isOwner": false,
  "roleId": "r-1", "roleName": "Supervisor", "roleNameAr": "مشرف" }
```

- Sub-admin: its own `admins` row; editable `name`, `email`, `password` (all optional).
- Owner (`isOwner: true`, role fields `null`): editable `email` and `password`. `name` → `400` (the organization
  name is edited with `PUT /profile`).
- `email` must be unique across organizations AND admins (any organization, super admins too) → `409` otherwise.
- `roleId`, `organizationId` and `id` → `400` (role and organization never change here).
- The response never contains a password.

### 6.3 Password change (both endpoints)

- `password` (min 6 characters) requires `currentPassword`: missing → `400` (`errors[].field = currentPassword`),
  wrong → `400 "Current password is incorrect"` (generic). The new password is hashed with bcryptjs.
- *(provisional)* The current token stays valid, and other sessions are not revoked (see "Questions for the team").

## 7. Payment decision notifications (parent app)

When the super admin approves or rejects a MANUAL plan payment, the parent gets a notification. Not in the contract.

- `alertType`: `paymentApproved` (the subscription started) or `paymentRejected`.
- Same notification object as the other types (`GET /api/parents/notifications`): `studentId`, `studentName`, `tripId`,
  `rideName`, `pickupPointId`, `order` are `null`; `referenceId` is the payment id.
- Listed when no `studentId` filter is sent; excluded when a `studentId` filter is sent.
- The object has no text field: for a rejection, read the reason from `GET /api/parents/payments/{referenceId}`
  (`rejectReason`).
- Push (FCM): visible, ar/en text with the plan name. `data`: `alertType`, `referenceId` = payment id, `studentId`,
  `tripId`, `pickupPointId` = `""`.
- Created in the same transaction as the decision, so it exists exactly once. A push failure never fails the decision.
- Gateway results (paid or failed through the callback) create no notification.

## 8. Payment method extension fields (super admin settings screen)

Two optional fields on an INTEGRATION payment method, on top of contract §11 (`/api/superadmin/payment-methods`).
Add them to the gateway form. A manual method rejects both (`400` on that field).

| Field | In the request | In the response |
|---|---|---|
| `apiKey` | Paymob account API key (Settings → Account info). Optional. Omitted or `""` on PUT keeps the stored key. | Never returned. `hasApiKey: true|false` instead. |
| `redirectionUrl` | Where Paymob sends the parent after paying. Optional, absolute URL, https in production. `null` on PUT clears it. | Returned as is. |

- `apiKey` is stored encrypted like `secretKey` and `hmac`. With an `apiKey` the server confirms every successful
  callback with Paymob's transaction inquiry before marking the payment paid; without one the inquiry is skipped
  (the HMAC, the amount, the currency and the unique transaction id are always checked). Show `hasApiKey` on the
  screen so the admin knows whether the inquiry runs.
- Every Paymob setting now comes from the payment method; nothing is configured in the server environment except
  the encryption key. A change on the screen applies to the next payment immediately.

## 9. Aboneh extensions (contract v1.7)

- `GET /api/organization/ride-offers` (`page`, `limit`): open offers plus those this Aboneh answered, each with `myReply`
  (or `null`). The child and the parent are not shown.
- `GET /api/parents/ride-offers` (`page`, `limit`, `studentId`): the caller's offers with their replies.
- `orgTypeCode` (`"aboneh"` or `null`) in the organization login user and `GET /api/organization/profile`: the dashboard
  uses it to choose the Aboneh or the school screens.
- A subscription object has `price`; its `trip` is `null` when it came from a ride offer.
- Trip `students[]` items have `status` (`seated` or `pendingParent`), and a trip has `removedStudents`.
- `POST /api/organization/drivers/{id}/wallet` accepts an optional `Idempotency-Key`.

## 10. Excel template and file import

> **Difference from the contract (§15).** The contract names `GET /{resource}/import-template` and the file
> `{resource}-import-template.xlsx`. This API serves `GET /{resource}/template` and `{resource}-template.xlsx`. The
> column order of pickup points and organizations also differs: compare a filled sheet with the downloaded template.

On top of contract §15. For every resource that has `POST /{resource}/import`:

1. `GET /{resource}/template` downloads `{resource}-template.xlsx` (binary, not the JSON envelope; send the bearer token and
   save the response as a blob). Permission: the same `create` permission as the import. The lists are read at download time,
   so download a new template after adding zones, roles, cities, and so on.
   - Sheet `Data`: row 1 holds the column names (do not rename them), rows 2 to 501 are for the records. Dark headers are
     required, grey ones are optional.
   - List columns (`zoneId`, `roleId`, `vehicleTypeId`, `countryId`, `cityId`, `orgTypeId`, `planId`, `status`,
     `orgCollectCash`) are dropdowns with names. In the organization sheet, the city list follows the chosen country.
   - Sheet `Instructions`: every column in English and Arabic with its format and an example.
2. `POST /{resource}/import` with `{ "file": { "fileName", "mimeType", "base64" } }` (.xlsx, at most 2 MB), or `{ "rows": [...] }`
   as before. Send one of them, not both.
   - A file that is not Excel, has wrong headers, no rows or more than 500 rows → `400`, and nothing is imported.
   - Otherwise `200 { created, failed }` as in §15. For a file, each failed item also has `excelRow`, the row number in Excel.
3. Show the failed rows, let the user correct them, and upload ONLY those rows: the created ones are already saved.

JSON `rows` accept the same list values: an id, the label of the template, or the name in English or Arabic. A name that
fits several records fails its row.

## 11. Alternative phone in the super admin parent list

`GET /api/superadmin/parents` items also return `alternativePhone` (string or `null`), next to `phone`. `search` still matches only the name and `phone`.

## 12. Second parent phone on organization students

`parentNum2` (string or `null`) is an optional field of `POST /api/organization/students` and `PUT /students/{id}`. On an
update, omitting it keeps the stored number and `null` clears it. An empty string returns `400`.

The organization student objects (list, get by id, create and update responses) return it. When the school typed none, they
return the `alternativePhone` of the first linked parent who saved one, else `null`. A form that sends this value back on an
update stores it as the school's own number. It is not an import column.
