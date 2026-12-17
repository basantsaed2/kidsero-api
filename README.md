# Kidsero API

Multi-tenant school-bus and trip management backend built with **Node.js**, **TypeScript**, **Express 5**, **Prisma 7**, and **MySQL**.

## Stack
- **Runtime / Language**: Node.js, TypeScript (`strict`)
- **Framework**: Express 5
- **Database / ORM**: MySQL (XAMPP / MariaDB) + Prisma 7 (`@prisma/adapter-mariadb`)
- **Validation**: Zod v4
- **Auth & Security**: JWT (`HS256`), `bcryptjs`, `helmet`, `cors` (env allowlist), `express-rate-limit`

## Panels & Base Paths
| Panel | Base Path | Auth Identifier |
| --- | --- | --- |
| Super Admin | `/api/superadmin` | Email + Password |
| Organization Admin | `/api/organization` | Email + Password |
| Driver / Coordinator App | `/api/drivers` | Phone + Password |
| Parent App | `/api/parents` | Phone + Password (sign up with student codes) |
| Financial App (department) | `/api/financial` | Phone + Password (created by the organization) |
| Payment callbacks (public) | `/api/payments` | None — Paymob HMAC signature (extension) |
| Live tracking (Socket.IO) | `/socket.io` | Same access token in the handshake (`docs/SOCKET_EVENTS.md`) |

## Folder Structure
```text
prisma/
  schema/                # Multi-file MySQL schema & indexes
  seed.ts                # Idempotent seed (Super Admin role/user + Settings singleton)
src/
  config/                # env.ts (Zod-validated), constants.ts (permissions, defaults, timezone)
  core/
    errors/              # AppError classes (400/401/403/404/409)
    events/              # Realtime event publisher interface (business code emits only through it)
    middlewares/         # authenticate, requirePanel, can, validate, rate-limit, errorHandler
    utils/               # response envelope, pagination, file-storage (Base64 -> uploads/)
  modules/               # Shared business logic (schema, repository, service) across 21 modules
  panels/
    superadmin/          # controllers/ + routes/ + superadmin.routes.ts
    organization/        # controllers/ + routes/ + organization.routes.ts
    driver/              # controllers/ + routes/ + driver.routes.ts
    parent/              # controllers/ + routes/ + parent.routes.ts
  prisma/                # Prisma client + tenant.extension.ts (forTenant)
  realtime/              # Socket.IO server, rooms, SocketIoRealtimePublisher (the only emitter)
  services/              # Third-party provider clients/adapters, no database, no business rules, injectable
    notifications/       # FCM client, push payload, outbox dispatcher, parent notifications
    paymob/              # Paymob HTTP client (PaymobClient) and callback HMAC
  webhooks/              # Public payment-provider callbacks (Paymob), outside the panels
  app.ts                 # Express app setup
  server.ts              # HTTP + Socket.IO server + graceful shutdown (SIGTERM/SIGINT)
test/                    # All tests (*.test.ts), mirroring src/ (never next to the source)
scripts/                 # generate-openapi.ts, fcm-test.ts
docs/                    # API contracts, openapi.json, CONTRACT_EXTENSIONS.md, SOCKET_EVENTS.md, SCALING.md
secrets/                 # Firebase service account (git-ignored, never committed)
uploads/                 # Local file storage (git-ignored except .gitkeep)
tsconfig.json            # Type-check config: src + test + scripts (no rootDir)
tsconfig.build.json      # Build config: rootDir ./src, outDir ./dist (no tests)
```

## Setup from Zero (XAMPP MySQL)
1. Start **MySQL** in XAMPP Control Panel and create the database:
   ```sql
   CREATE DATABASE kidsero CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. Copy `.env.example` to `.env` and fill in your local values:
   ```bash
   cp .env.example .env
   ```
3. Install dependencies and generate Prisma Client:
   ```bash
   npm install
   npx prisma generate
   ```
4. Run database migrations and seed initial data:
   ```bash
   npm run db:migrate -- --name init
   npm run db:seed
   ```
5. Start the development server:
   ```bash
   npm run dev
   ```
   Verify health check: `GET http://localhost:3000/health`

## Running Tests & Typecheck
```bash
npx tsc --noEmit
npm test          # runs test/**/*.test.ts
npm run build     # prisma generate + tsc -p tsconfig.build.json → dist/ (no tests)
```
All tests live in `test/`, mirroring `src/` (e.g. `src/modules/parents/x.ts` → `test/modules/parents/x.test.ts`).

## Production Notes
- `NODE_ENV=production` requires:
  - `JWT_SECRET` at least 32 characters (non-placeholder).
  - `CORS_ORIGINS` non-empty comma-separated allowlist.
  - Set `TRUST_PROXY=1` (or hop count) if running behind Nginx/load balancer.
- Expired `revoked_tokens` rows and push deliveries older than 30 days are pruned by the daily cleanup in `server.ts`.
- Payments: every Paymob setting (secret key, public key, integration id, HMAC, callback URL, API key, redirection URL) is entered per payment method in the super admin settings screen and stored in the database; a change applies to the next payment without a restart. The ONLY payment variable in the environment is `PAYMENT_SECRETS_KEY` (32 bytes, base64), and production refuses to start without a valid one. It cannot live in the database: it is the key that encrypts the gateway secrets stored there, so keeping it next to them would let anyone with a database dump or backup decrypt every secret. Changing it makes the stored secrets unreadable (re-enter them in the settings screen). Expired `idempotency_keys` are pruned by the daily cleanup.
- Roles: `GET /api/superadmin/plan/select` needs `plans` view. A super admin role that manages organizations also needs `plans` view to fill the plan dropdown on the organization screens.
- Push: put the Firebase service account in `secrets/firebase-service-account.json` (or `FIREBASE_SERVICE_ACCOUNT_JSON`); without it push is disabled with a warning.

## Questions for the Team
- **Invoice amount formula** *(provisional)*: `max(0, students - freeStudentLimit) * pricePerStudent + max(0, vehicles - freeVehicleLimit) * pricePerVehicle`, with plan values snapshotted at generation time.
- **Double-booking on trips**: Should creating/updating a trip reject (`409`) when a `driverId`, `coordinatorId`, or `vehicleId` already has a non-canceled run on the same `date` and `startTime`? (Contract §2.14 is currently silent; not implemented.)
- **Overlapping invoice periods**: Should `POST /organization/generate-invoice/{orgId}` reject (`409`) if an invoice already exists for an overlapping `[startDate, endDate]` period for the same organization? (Contract §1.10 is currently silent; not implemented.)
- **Student pickup-point assignment on POST/PUT trips** *(provisional)*: `POST` and `PUT /api/organization/trips` accept an optional `pickupPointId` inside each `students[]` item, validated to belong to the trip's route (`400` otherwise) and stored in `trip_students`. Students without a `pickupPointId` are omitted from stop alerts.
- **Organization `/trips/{id}/track` and `/trips/{id}/alerts` run selection** *(provisional)*: `{id}` is `trip.id`; the endpoint selects the `inProgress` run if one exists, otherwise today's run (`APP_TIMEZONE = Africa/Cairo`). `track` returns `409` if that run is `notStarted`.
- **Parent notifications are also pushed (FCM)** *(extension, not in contract v2)*: `parent_notifications` rows are still stored and read through `GET /api/parents/notifications`; since the push extension they are also sent to the parent's registered devices through Firebase Cloud Messaging (see `docs/CONTRACT_EXTENSIONS.md`). No SMS or sockets.
- **Student transfer between organizations** *(provisional; since v1.3 Phase 2 the move happens only when a linked parent accepts the transfer request, §6.3)*: the move rules below are applied at accept time. `409` if the student is on a trip of the old organization that has an `inProgress` run. Otherwise, in the same transaction, the student is removed from the old organization's trips that have no `finished` or `inProgress` run (`trip_students` rows deleted); rows on trips with a finished run stay as history. Consequence to confirm: a repeating trip of the old organization that already has a finished run keeps the student for its future runs (the old org's driver app still lists the student). Parent notifications and the parent home only use the student's CURRENT organization, so the parent is not notified by the old organization's bus.
- **Complete at the child's own stop** *(provisional)*: literal reading of §4.7 — `complete` at the child's own stop creates no parent notification (`stopUpdated` is only for "any other stop").
- **Trip id in the parent app** *(provisional)*: `GET /api/parents/home` trip `id` and `GET /api/parents/notifications` `tripId` are the `trip_run.id` (same as the driver app). The parent home lazily creates today's run of unlimited repeating trips (same idempotent generation as the driver app).
- **Students without `pickupPointId`** *(provisional)*: they get no parent notifications (and stay out of stop alerts).
- **Delete-from-org with active trips** *(provisional, contract silent)*: `DELETE /students/{id}` returns `409` while the student is on a trip of this organization that is not canceled and still has a `notStarted`/`inProgress` run (or is an unlimited repeat). Rows on finished trips stay as history. Before v2 any trip assignment blocked the delete.
- **Parent home / children trip selection** *(provisional)*: canceled runs are not listed. `GET /children` `pickupPointId` is the child's stop on the earliest (by `startTime`) of today's trips when there are several.
- **Push text language** *(provisional)*: the text uses the device `language` (`ar` default). Login/signup with an `fcmToken` and no `language` stores `ar` (overwriting a stored `en`); `PUT /devices` without `language` keeps the stored one. Should the default come from somewhere else (e.g. a parent profile setting)?
- **`stopUpdated` as a silent push** *(provisional)*: sent data-only (no visible notification, APNs background / priority 5). iOS may delay or drop silent pushes. Should it be visible, or not pushed at all?
- **Logout removes the token** *(provisional)*: `POST /logout` with `fcmToken` deletes that device; logout without it keeps the device (the phone keeps receiving pushes until the token is reused or becomes invalid). Should logout without a token remove all of the parent's devices instead?
- **APNs key for iOS** *(needed)*: iOS delivery needs an APNs auth key (.p8) uploaded in the Firebase console (Project settings → Cloud Messaging). Without it Android works and iOS sends fail.
- **`INVALID_ARGUMENT` deletes the device** *(provisional)*: FCM `invalid-argument` is treated as a dead token, like `UNREGISTERED`. A payload bug would then also delete valid devices; it could instead be treated as a failed delivery only.
- **Dry run** *(provisional)*: `FCM_DRY_RUN=true` validates each message with Firebase (`validateOnly`) and marks the delivery `skipped` with `lastError = "dry run (validateOnly)"`, so it is never sent later.
- **v1.3 permission names** *(provisional)*: same style as the existing constants. Super admin `parents` (view only), `parent_plans` (Phase 1), `payouts` (later phase). Organization `financial_departments`, `student_transfers` (later phases).
- **v1.3 socket `tripId`** *(decided, Phase 4)*: every socket event carries `tripId` = `trip_run.id` (like the driver and parent apps) plus an extra key `scheduleId` = `trip.id` (extension, documented in `docs/SOCKET_EVENTS.md`).
- **v1.3 push for `absent`, `arrivedHome`, `transferRequest`** *(decided)*: visible push with ar and en texts, no silent variant.
- **v1.3 pending transfer cleanup** *(decided)*: a pending transfer request becomes `canceled` when the student leaves the current organization or is moved by another accepted transfer. Accepting a request whose target zone no longer exists or whose target organization is inactive returns `409` and sets the request to `canceled`.
- **v1.3 transfer object** *(decided)*: the object defined in §6.3 (the contract's "2.16" reference is wrong).
- **v1.3 Pro gate scope** *(decided)*: per §9.2 and §9.3. Wallet read, wallet transactions, departments, products, categories, blocks and purchases all need financial access. `GET /departments/{id}/categories` follows the products rule (the department must belong to the current organization of at least one linked child, else `404`).
- **v1.3 money minimum** *(decided)*: payouts, charges and prices must be `> 0` (the stricter field rule wins over the general "≥ 0").
- **v1.3 boarding errors** *(decided)*: the `409` conditions in §7.1 belong to `POST /trip/pickup-point/boarding`; `complete` on afternoon trips stays as in §3.5.
- **v1.3 `trip:status` on start/end** *(decided)*: a morning start sends stop 1 (`pickupPointId` = stop 1, `pickupPointStatus` = `approaching`); an afternoon start and a trip end send nulls.
- **v1.3 `notRiding` vs `absent`** *(decided)*: both labels stay: attendance status `notRiding`, notification `absent`.
- **v1.3 notification `referenceId`** *(decided)*: every notification object has `referenceId` (null unless a transfer). A transfer notification has null `rideName`, `order`, `tripId` and `pickupPointId`.
- **v1.3 financial token after a profile change** *(decided)*: stays valid.
- **v1.3 admin `/parents` subscription** *(decided)*: the active subscription with the latest `endDate`, or null.
- **v1.3 driver action schemas** *(decided)*: start, end, arrive, complete, boarding and arrived-home each get their own strict schema (extra keys → `400` where the contract says so).
- **v1.3 `/pay` check order** *(decided)*: body validation `400`, studentCode `404` (v1.5; was bracelet), Pro plan `403`, blocked `403`, inactive or foreign variation `400`, insufficient balance `400`.
- **v1.3 student delete on organization delete** *(decided, Phase 3)*: `students.organization_id` `onDelete Cascade` becomes `SetNull`; a student holding a wallet must never be deleted by an organization delete.
- **v1.3 outgoing transfers**: the old organization gets no view of outgoing transfer requests and no notification when it loses a student. Is that wanted?
- **v1.3 payments provider** *(decided, changed in v1.4)*: Paymob (Egypt, EGP only), Intention API + Unified Checkout, "Transaction Processed Callback" verified with HMAC-SHA512. Since v1.4 the gateway credentials live on the payment method (super admin, encrypted), not in env. The server creates the payment and decides the amount; only a verified callback (also confirmed with Paymob's transaction inquiry API) makes it `paid`. The trusting wallet verifier is development/test only and never runs in production (`ALLOW_UNVERIFIED_PAYMENTS` was removed).
- **v1.3 active subscription** *(decided)*: `status = active` and today (`APP_TIMEZONE`) `<= endDate` (inclusive); `endDate = startDate + durationDays`. Computed on every read, never stored as a flag.
- **v1.3 financial phone** *(decided)*: unique among financial departments only.
- **v1.3 add-existing transfer response** *(decided)*: `201` with the §6.3 message "Transfer request sent to the parent".
- **v1.3 transfer accept** *(decided)*: same rules as the earlier student move (`409` while the student is on an `inProgress` trip of the old organization; otherwise removed from the old organization's trips that have no finished or inProgress run; history kept). Wallet balance and bracelet stay.
- **v1.3 idempotency keys** *(decided)*: `POST /api/financial/pay` requires `Idempotency-Key` (8–128 of `[A-Za-z0-9_.:-]`, else `400`). Optional on `POST /api/financial/payouts`, `POST /api/organization/financial-departments/{id}/payouts`, `POST /api/parents/wallet/charge`. Same key + same body → stored response, same status, header `Idempotent-Replay: true`; different body → `422`; still in flight → `409`. Scope = panel + actor; keys expire after 24 h (daily cleanup). In-flight detection is process-local (single instance); across instances the unique `(scope, key)` index still blocks a double execution (`409`, then a retry replays).
- **v1.3 morning-absent notifications** *(decided)*: a student marked absent in the morning still receives the normal approaching/arrived parent notifications.
- **v1.3 Socket.IO scale** *(decided)*: single instance for now (no Redis adapter), ready to scale later; the last driver location is not stored.
- **Paid payment never claimed**: a WALLET payment can be `paid` but never claimed by `POST /wallet/charge` (the app crashed). Should the server auto-claim or refund it? Today it stays `paid` and unclaimed. (Plan payments start or extend the subscription in the callback itself.)
- **Refund after a claim** *(provisional)*: a refund or void callback marks the payment `refunded`; if it was already used (a subscription started or extended, or a wallet charge), nothing is reversed: the server only logs "MANUAL REVIEW". Should it end or shorten the subscription / debit the wallet?
- **Paymob keys and callback URL** *(needed)*: per payment method in the settings screen (super admin, §11): test vs live secret/public keys, integration id, HMAC, the public callback URL `https://<api-host>/api/payments/callback`, and (extensions) the account API key for the inquiry and the app's redirection URL. Nothing Paymob-related is in env.
- **Paymob billing data** *(provisional)*: the Intention API requires `first_name`, `last_name`, `email`, `phone_number`. Parents have no email, so the server sends `parent-<id>@no-email.kidsero.invalid` and splits the parent name. Paymob may reject the placeholder; should parents get an email field?
- **HMAC null values** *(provisional)*: Paymob's docs do not say how a null field (e.g. `source_data.pan` for a wallet) is serialized; the server uses an empty string. To confirm with a real wallet/kiosk test callback.
- **Declined transactions** *(provisional, v1.4)*: a valid declined callback marks the payment `failed` (§11.5) without storing the transaction id, so a later successful retry on the same checkout still makes it `paid`. A pending callback changes nothing. An amount/currency mismatch marks it `failed` with the transaction id.
- **Plan price changed after payment** *(v1.4)*: the amount and the plan (name, duration, flags) are snapshotted on the payment at `POST /subscribe`; approval or the callback starts the subscription from that snapshot, so a later price edit does not matter.
- **Plan delete** *(provisional)*: `DELETE /parent-plans/{id}` is allowed when no subscription on it is active; ended subscriptions keep their snapshot and their `parentPlanId` becomes null.
- **Subscription `canceled` status** *(provisional)*: reserved; there is no cancel endpoint in the contract.
- **Callback limits** *(provisional)*: `/api/payments/callback` (alias `/api/payments/paymob/processed`) has its own rate limit (600/min per IP) and a 64 KB body limit; an invalid HMAC, an unknown payment or a malformed body returns `400` with no change (v1.4; it was `401` / `200`); an unreachable inquiry API returns `503` so it can retry.
- **Oversized bodies** *(changed)*: a body above a route's limit now returns `413` (it was a `500`).
- **Attendance scope** *(provisional)*: only students currently in the trip's organization take part in boarding and the afternoon start list (a student who moved away stays on old trips as history; listing them → `400`). A morning student without a `pickupPointId` is on no stop, so they never get a boarding mark (`attendanceStatus` stays null).
- **Boarding id not on the stop** *(provisional, contract silent on the code)*: `400` with `errors[].field = studentIds`.
- **Re-sent boarding list** *(provisional)*: only students whose status changes get a new `absent` notification and a `student:attendance` event. A student who was absent and is then boarded gets the event, but the earlier `absent` notification stays in the list.
- **Attendance notifications without a stop** *(provisional)*: `absent` and `arrivedHome` are sent even when the child has no `pickupPointId` on the trip (`pickupPointId` and `order` are null in the notification). Stop alerts still skip those children.
- **Empty afternoon start list** *(provisional)*: `studentIds: []` is accepted (everyone `notRiding`); only a missing key is `400`.
- **Strict driver schemas** *(changed)*: extra keys on start, end, arrive, complete, boarding and arrived-home now return `400` (they were ignored before).
- **add-existing status** *(changed)*: the immediate add now returns `201` as the contract says (it returned `200`).
- **Transfer cancel response** *(provisional)*: `DELETE /student-transfers/{id}` returns `200` with `data: {}` (CRUD convention). `decidedAt` is also set when a request is canceled.
- **Accept after the student left** *(provisional)*: when the student is no longer in the request's source organization, accept cancels the request and returns `409` (same as an inactive target or a deleted zone).
- **Unlinked parents and pending requests** *(decided)*: when the LAST linked parent unlinks the child (`DELETE /api/parents/children/{studentId}`), the student's pending transfer requests become `canceled` (`decidedAt` set) in the same transaction (student row locked). While another parent stays linked, the request stays pending.
- **Transfer push text** *(provisional)*: "<organization> asked to transfer <child>" (ar/en), using the requesting organization's name. Push `data` gains `referenceId` (empty string when null); `tripId` and `pickupPointId` are empty strings for a transfer.
- **Department ledger sign** *(provisional)*: `department_transactions.amount` is signed (sale +, payoutHold −, payoutRejected +), so `availableBalance = Σ amount`. `wallet_transactions.amount` is always positive (`type` gives the direction).
- **Money endpoint status codes** *(provisional)*: `POST /api/financial/pay`, the payout requests and `POST /api/parents/wallet/charge` return `201` (they create a row).
- **Money date ranges** *(provisional)*: `startDate`/`endDate` on dashboard, reports and ledgers are `APP_TIMEZONE` days (inclusive); `endDate < startDate` → `400`.
- **Inactive product on /pay** *(provisional)*: an inactive product or variation, or one of another department → `400` (field `items`).
- **Products without an active variation** *(provisional)*: hidden from the parent product list.
- **Blocks visibility** *(provisional)*: `GET /blocks` and `isBlocked` show only the calling parent's blocks; `/pay` honors the block of ANY linked parent. A block target outside the child's current organization → `404`.
- **Organization delete with departments** *(changed)*: an organization with financial departments cannot be deleted (`409`, like other in-use data); `financial_departments.organization_id` is `Restrict`.
- **Student FK on organization delete** *(changed, Phase 3)*: `students.organization_id` is now `SetNull` (it was `Cascade`) so a student with a wallet is never deleted with an organization.
- **Student responses** *(changed)*: organization student objects gain `walletBalance` (read-only). v1.5 removed `braceletNfcId` (the bracelet carries `studentCode`). `GET /students/existing` (another organization's students) does NOT return them (privacy).
- **v1.3 payout permissions** *(provisional)*: organization `payouts` view/create (department payouts) and `financial_departments` view/create/update/delete; super admin `payouts` view/update (approve and reject).
- **Category update** *(provisional)*: partial, like the other PUTs.
- **Variation order** *(provisional)*: `createdAt`, then `id`.
- **decidedByAdminId** *(provisional)*: stored on payouts for the audit, not returned (the contract object is unchanged).
- **Wallet maximum** *(provisional)*: a charge that would push the balance over DECIMAL(12,2) → `400`.
- **Report names** *(provisional)*: reports show the CURRENT category/product names, falling back to the purchase snapshot when the category was deleted.
- **Minimum payout amount**: today any amount `> 0` up to `availableBalance`. Should there be a minimum?
- **One pending payout per department**: today several pending payouts are allowed (each holds its amount). Should a second request return `409`?
- **Payout notifications**: nobody is notified when a payout is approved or rejected (the department sees it in its list). Should the department or organization be notified?
- **Bank transfer reference**: approve takes no body; no bank transfer reference is recorded. Should approve accept one?
- **Wallet refunds**: there is no way to refund wallet money to a parent or to reverse a purchase. How should refunds work?
- **Socket panels** *(provisional)*: super admin and financial department tokens are rejected at the handshake (`403 "This account cannot use live tracking"`); the contract lists only organization, parent and driver tokens.
- **Organization room permissions** *(decided)*: an organization user joins `organization:{id}` only if they are the owner or their role has `trips` `view` (`hasPermission`, the same rule as `can("trips","view")`, read at the handshake). Others connect but receive nothing. A role change applies on the next connection.
- **Attendance and transfer events audience** *(provisional)*: `student:attendance` and `transfer:request` go to the parent room only (the organization room does not get them), as in the §0.10 table.
- **Socket session end** *(decided)*: a logout disconnects every socket of that token, and a socket closes when its token expires. An organization changed from `active` to `inActive` (super admin PUT) disconnects every socket of that organization (users and drivers) through `RealtimeEventPublisher.disconnectOrganization` (no-op by default, Socket.IO class: room `org-members:{id}`), after the update. A deleted account still keeps its open sockets until reconnect or expiry.
- **Location rate limit** *(provisional)*: at most one `location:update` per second per connection; every event counts (also invalid ones); extra events get `{ ok: false, message: "Too many location updates" }`. A driver with two connections can send two per second.
- **Location while the organization is inactive** *(provisional)*: `Trip not found` (the run lookup requires an active organization).
- **scheduleId on student:attendance** *(provisional)*: like the trip events, `student:attendance` carries `scheduleId` = `trip.id` (extension).
- **trip:status details** *(provisional)*: complete → `pickupPointStatus = completed` for that stop and `currentPickupPointId` = the next stop (null after the last one); boarding save → `arrived` for that stop. `tripStatus` and `currentPickupPointId` are read after the commit.
- **Event order and delivery** *(provisional)*: trip events are built in the background after the commit (audience query), so two very close events can arrive out of order; no replay after a reconnect (clients reload over HTTP).
- **Push lease fence** *(changed, Phase 4)*: a push run's outcome update now also requires `nextAttemptAt = <its lease end>`, so a run that outlived its 2-minute lease cannot overwrite the row's new claim. A row can still be sent twice if one batch takes longer than 2 minutes.
- **Socket handshake rate limit** *(decided)*: 30 handshakes per minute per IP (every attempt counts; client IP with the Express `TRUST_PROXY` rule) → `connect_error` `429`, checked before any token or database work; in memory per instance (shared store when scaling, `docs/SCALING.md`). At most 5 open sockets per account (`user:{panel}:{id}` room): the oldest is disconnected.
- **Revoke other sessions on password change** *(question)*: `PUT /api/organization/profile` and `PUT /api/organization/account` keep the current token valid after a password change (provisional) and do NOT revoke the user's other sessions (other devices stay logged in until their tokens expire). Should a password change revoke every other token of that account (and disconnect their sockets)?
- **v1.4 method delete** *(provisional)*: `DELETE /payment-methods/{id}` returns `409` while a `pending` OR `processing` payment uses it (the contract only names pending; an integration payment waiting for its callback is processing). Finished payments keep their rows with `paymentMethodId` set to null.
- **v1.4 one callback URL for every method** *(provisional)*: each integration method stores its own `callbackUrl`, but the server has one public route (`/api/payments/callback`); the payment found from `special_reference` tells which method's HMAC to use. The stored `callbackUrl` is sent to the gateway as the intention's notification URL.
- **v1.4 old payments** *(provisional)*: payments created before v1.4 have no `paymentMethodId`, so a late callback for them cannot be verified and returns `400`.
- **Notifications for gateway results**: a verified callback (paid, subscription started or extended, or failed) creates NO parent notification today; only manual approve/reject do. Should gateway results notify the parent too?
- **Receipts retention**: receipt images stay in `uploads/receipts/` forever (also after a reject). How long should they be kept, and should rejected receipts be deleted?
- **6.2 table lists `studentCode` as a request key**: §6.2 shows a `studentCode` row (request `string`, not required), but §14A.1 says studentCode is never sent in a create or update body. The server follows §14A.1 (studentCode is ignored on create/update). Confirm the table row is only informational.
- **v1.6 import details** *(provisional)*: status `200` even when rows fail; blank cells count as missing; values are converted to the column type when that is unambiguous (Excel day number → date, `"20"` → 20, `TRUE` → true; `31/01/2028` is refused); an unknown column fails its row; `braceletNfcId` is not a student column (removed in v1.5).
- **v1.6 admin import path** *(provisional)*: §15 says `/api/organization/admins/import` but the admin routes are `/api/organization/admin` (§1.13); only `/admin/import` exists.
- **v1.6 import speed**: each row with a password costs one bcrypt hash (about 0.09 s on the dev machine), so 500 drivers or admins take about 45 s in one request. Proxy and client timeouts must allow it, or the dashboard should send smaller batches.
- **v1.6 daily limit owner** *(provisional)*: one limit per child, shared by all linked parents (any of them with financial access changes it). `remaining` is negative when the limit is lowered below today's spending.
- **v1.6 rejected purchases** *(provisional)*: a blocked sale whose items are also invalid returns `403` but is not stored (it has no price). Each refused attempt stores its own row. A product with only rejected purchases still cannot be deleted (`409`).
- **v9 scan rules** *(provisional)*: the §8.5 rules table sits under `/pay/scan`, but a scan has no items, so scan checks only `404` (code / organization) and `403` (Pro plan); blocks, the daily limit and the balance stay on `/pay`. `/pay/reject` checks only the `404`.
- **v9 scan is not enforced**: nothing in `/pay` proves that a scan happened; the cashier app must follow the steps. Should `/pay` require a scan token?
- **v9 reject repeats**: every reject notifies the parents again (no limit). The notification does not name the department. Should it?
- **v9 student photo** *(provisional)*: one photo per student. The last write wins: a parent linking the child replaces the photo of the school or of another parent, and a school update replaces the parent's.
- **v1.7 independent drivers (§24)** *(blocked)*: `/api/aboneh-drivers` is NOT implemented. The contract reserves the path but does not specify signup, so no such account, vehicle or trip can exist. Who creates the account, and how are the vehicle and trips created? Until then `kind` / `from` are always `organization`.
- **v1.7 payment of a subscription** *(question)*: the contract does not say how a parent pays an Aboneh subscription, for which period, or when it ends. Nothing is charged: the price is snapshotted at the request, and the platform fee is stored on the subscription at accept (not returned by any endpoint). A subscription has no end date and no parent cancel endpoint.
- **v1.7 ride-offer subscription** *(provisional)*: it has no trip (`trip: null`, additive `price`). The Aboneh can place the child on one of its trips through `students[]`.
- **v1.7 extensions** *(provisional)*: `GET /api/organization/ride-offers` (without it an Aboneh cannot find an offer to answer; child and parent hidden), `GET /api/parents/ride-offers`, `orgTypeCode` in the organization login user and profile, permissions `subscription_requests`, `ride_offers`, `driver_wallets` (organization) and `aboneh` (super admin).
- **v1.7 subscription decisions**: the parent gets no notification when a request is accepted or rejected, and an Aboneh gets none for a new request or offer (the contract names only `schoolBusRequest`). Should they?
- **v1.7 accepting a school bus request** *(provisional)*: cancels ALL accepted Aboneh subscriptions of the child; `409` while the child is on an Aboneh trip in progress. Students already seated on the school trip are never asked.
- **v1.7 school trip coordinator**: §20 says `coordinatorId` "stays required for a school trip", but the API has always accepted null. Left unchanged; should it be enforced?

## Pickup-Point Tracking (v1.2)
- **Tables**: `trip_students.pickup_point_id` (nullable FK), `trip_run_pickup_points` (stop snapshot per run created on start), `trip_alerts`, `trip_alert_students`.
- **Driver App (`/api/drivers`)**: `GET /trips/:id/track`, `GET /trips/:id/alerts`, `POST /trip/pickup-point/arrive`, `POST /trip/pickup-point/complete`.
- **Organization Panel (`/api/organization`, read-only)**: `GET /trips/:id/track`, `GET /trips/:id/alerts`.

## Contract v2 — Global Students & Parent App
- **Students (§2.8)**: one person platform-wide. `students.organization_id`, `grade`, `classroom`, `zone_id` are nullable (the placement in the current organization). `studentCode`, `name`, `studentImage`, `parentNum` belong to the person; `studentCode` is generated once and never changes.
- **Org endpoints (`/api/organization/students`)**: `GET /existing?search=` (students NOT in this org; name or exact `studentCode`; `can("students","view")`), `POST /add-existing` (`can("students","create")`), `DELETE /:id` removes the student from this org only. Both static paths are registered before `/:id`.
- **Unscoped access**: only `src/modules/students/student-identity.repository.ts` reads/writes students across organizations (existing search, add-existing, remove-from-org). Everything else stays on `forTenant()`.
- **Tables**: `parents` (phone unique), `parent_students` (unique `(parent_id, student_id)`; a student can have many parents), `parent_notifications` (`alert_type` `driverComing|arrived|stopUpdated`; indexes `(parent_id, created_at)` and `(student_id)`). `revoked_tokens.panel` gains `parent`.
- **Parent endpoints (`/api/parents`, panel `parent`)**: `POST /signup`, `POST /login` (both rate-limited, `security: []`), `POST /logout`, `GET|PUT /profile`, `GET|POST /children`, `DELETE /children/:studentId`, `GET /home`, `GET /notifications`.
- **Notification rules (§4.7)**: created inside the trip start / arrive / complete transactions, one row per linked parent, only for students of the trip with a `pickupPointId` who are currently in the trip's organization. start → `driverComing` for stop-1 children; arrive at k → `arrived` (stop k), `driverComing` (stop k+1, `pickupPointId` = stop k), `stopUpdated` (others); complete at k → `stopUpdated` for every other child. Organization alerts (`trip_alerts`) are unchanged and independent.

## Parent Push Notifications (FCM) — extension, not in contract v2
Mobile contract: [`docs/CONTRACT_EXTENSIONS.md`](docs/CONTRACT_EXTENSIONS.md).

**Service account.** Download the Firebase service account JSON (Firebase console → Project settings → Service accounts) and save it as `secrets/firebase-service-account.json`. Never commit it: `.gitignore` ignores `secrets/`, `*firebase-adminsdk*.json` and `*service-account*.json`. On hosts without a file system, put the JSON (raw or base64) in `FIREBASE_SERVICE_ACCOUNT_JSON` instead; the file path wins when both are set.

| Env var | Default | Meaning |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | `secrets/firebase-service-account.json` | Service account file |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | empty | Raw or base64 JSON (used only if the file is missing) |
| `FCM_ENABLED` | auto | `true`/`false`; empty = on when credentials are found |
| `FCM_DRY_RUN` | `false` | Validate with Firebase but never deliver |
| `PUSH_WORKER_INTERVAL_MS` | `30000` | Background worker interval |
| `PUSH_MAX_ATTEMPTS` | `3` | Attempts per delivery before giving up |

The server always starts: without credentials it logs one warning (a louder one in production) and marks deliveries `skipped`.

**Design (outbox).**
- `parent_devices`: one row per FCM token (unique), owned by the parent who last registered it.
- `parent_push_deliveries`: one row per (notification, device), created in the same transaction as the `parent_notifications` row.
- `PushDispatcher` (`src/services/notifications/push-dispatcher.ts`) sends after the commit (fire-and-forget) and from an unref'd interval worker; it claims rows with a conditional update, requeues rows stuck in `sending` for more than 2 minutes, sends with `sendEach` in batches of 500, deletes devices on permanent token errors and retries transient errors with backoff. Shutdown stops the worker and waits for the batch in flight. Deliveries older than 30 days are removed by the daily cleanup.

**Extension endpoints.** `PUT /api/parents/devices`; optional `fcmToken` on `POST /logout`; optional `fcmToken`, `platform`, `language` on `POST /login` and `POST /signup`.

**Manual test** (sends one real push to one phone; prints only the masked token):
```bash
npm run fcm:test -- <device-fcm-token>
```

## Contract v1.3 — Phase 1: Parent Plans, Subscriptions, Paymob, Idempotency
- **Tables**: `parent_plans` (§5.3; `price` DECIMAL(12,2), `status` active|inActive), `parent_subscriptions` (snapshot of the plan name/price/duration/flags; `start_date`/`end_date` YYYY-MM-DD; `payment_id` unique = paymentReference; `parent_plan_id` nullable SetNull), `payments` (Paymob extension: `purpose` subscription|wallet, `amount` DECIMAL(12,2), `currency` EGP, `status` pending|paid|failed|refunded, `paymob_transaction_id` unique, `claimed_at`/`claimed_ref`; no card data), `idempotency_keys` (unique `(scope, key)`, `expires_at`). Migration `20261208000000_parent_plans_payments` (additive only).
- **Super admin (`/api/superadmin`)**: `/parent-plans` CRUD (`can("parent_plans", …)`; list filters `search`, `status`; DELETE `409` while a subscription on it is active), `GET /parents` (`can("parents","view")`; `search` name/phone, `hasActivePlan`), dashboard `summary.parentsNum`.
- **Parent (`/api/parents`)**: `GET /parent-plans` (active only, no pro check), `POST /subscribe` (replaced in v1.4 §11.5, see below), `GET /subscription` (active or `data: null`). Extension: `POST /payments`, `GET /payments/:id`.
- **Active subscription**: `status = active` AND today (`APP_TIMEZONE`) `<= endDate`; `endDate = startDate + durationDays`. Computed, never stored.
- **Pro gate**: `requireProPlan("financial" | "tracking")` (`src/core/middlewares/pro-plan.middleware.ts`) → `403 "Pro plan required"`. `subscriptionsService.anyLinkedParentHasFeature(studentId, …)` is the bracelet-pay check for Phase 3.
- **Subscribe transaction**: `SELECT … FOR UPDATE` on the parent row → active check → `PaymentVerifier.verifyAndClaim` (conditional `updateMany … claimedAt IS NULL`) → create the subscription. All in one transaction.
- **Paymob** (business logic in `src/modules/payments/`; HTTP client and HMAC in `src/services/paymob/`; docs read 2026-12-08): `POST https://accept.paymob.com/v1/intention/` (`PAYMOB_API_ORIGIN` constant in `src/config/constants.ts`) with `Authorization: Token <secret key>`, `amount` in integer cents, `currency` EGP, `special_reference` = `payments.id`. Callback `POST /api/payments/paymob/processed?hmac=…` (public, outside the panels, 64 KB body, own rate limit): HMAC-SHA512 over the documented 20 fields (`src/services/paymob/paymob-hmac.ts`, `timingSafeEqual`; since v1.4 `400` when invalid, with the method's own HMAC), success only when `success && !pending` and not voided/refunded, amount and currency must match (else `failed`), confirmed with `GET /api/acceptance/transactions/{id}` (auth token from `POST /api/auth/tokens` with the method's `apiKey`; skipped when the method has none) before `paid`; idempotent on the transaction id; refund/void → `refunded` (claimed → logged for manual review only). Tests inject a fake `PaymobClient` (`setPaymobClient`) and never call Paymob.
- **Verifier** (wallet charges only since v1.4): `getPaymentVerifier()` → the verified verifier in production, the trusting verifier in development and test (`decidePaymentMode()` in `src/config/payment-mode.ts`).
- **Idempotency**: `idempotent({ required })` middleware + `runIdempotent(tx, req.idempotency, status, fn)` inside the business transaction (`src/core/middlewares/idempotency.middleware.ts`). Expired keys are deleted by the daily cleanup.
- **Env**: see Contract v1.4 below (gateway keys moved to the payment methods). Never logged.
- **Money**: `src/core/utils/money.ts` (`positiveMoneySchema`, `toDecimal`, `toCents`, `moneyToNumber`, `sameMoney`): DECIMAL(12,2), Prisma.Decimal or integer cents only, at most 2 decimals, numbers in responses.

## Contract v1.3 — Phase 2: Attendance, Transfers, New Notification Types
- **Tables**: `trip_attendances` (one row per `(run_id, student_id)`, unique; `status` boarded|absent|toBeDropped|arrivedHome|notRiding, `marked_at`, `pickup_point_id` nullable), `student_transfer_requests` (`status` pending|accepted|rejected|canceled, `from_organization_id` SetNull, `to_organization_id` Cascade, `zone_id` SetNull, `decided_by_parent_id`, `decided_at`), `trip_run_pickup_points.boarding_saved_at`, `parent_notifications.reference_id` (and `run_id` / `trip_id` / `pickup_point_id` now nullable), `ParentAlertType` + absent|arrivedHome|transferRequest. Migration `20261209100000_attendance_transfers` (existing rows kept).
- **Driver (`/api/drivers`)**: `POST /trip/pickup-point/boarding` (§7.1, morning only, current arrived stop, replaces the list until complete), `POST /trip/students/arrived-home` (§7.2, afternoon, toBeDropped → arrivedHome, callable many times). `POST /trip/start`: morning rejects `studentIds` (400), afternoon requires them (400) as a subset of the trip's students (toBeDropped / notRiding). `complete` on a morning trip → `409 "Boarding list is required"` until boarding succeeded for that stop (also enforced in the conditional update). One strict schema per action (`src/modules/drivers/driver-app.schema.ts`).
- **Attendance module** (`src/modules/attendance/`): every change + its `absent` / `arrivedHome` notifications + push outbox rows run in ONE transaction; the boarding save locks the stop row (`updateMany … status = arrived`), arrived-home is a conditional `updateMany … status = toBeDropped` whose count must match.
- **Parent (`/api/parents`)**: `GET /attendance?studentId&date` (§9.6, no Pro check, 404 unlinked, one row per trip), `GET /home` trips gain `attendanceStatus` (null until marked), `GET /notifications` items gain `referenceId` (trip fields null for a transfer), `GET /transfer-requests`, `POST /transfer-requests/:id/accept|reject` (§9.7, no body, no Pro check).
- **Organization (`/api/organization`)**: `POST /students/add-existing` → student in no org: added (201); in another org: transfer request + `transferRequest` notification for EVERY linked parent (201, message "Transfer request sent to the parent"); 409 already here / no linked parent / pending exists. `GET /student-transfers` (requests TO this org; `page`, `limit`, `status`; `can("student_transfers","view")`), `DELETE /student-transfers/:id` (cancel own pending; `can("student_transfers","delete")`).
- **Transfers** (`src/modules/transfers/`): creation and accept lock the student row (`SELECT … FOR UPDATE`, `studentIdentityRepository.lockStudent`); one pending request per student; first parent decision wins (conditional update on `pending`); accept reuses `studentIdentityRepository.moveStudentInTx` (same move rules as before) in the same transaction; inactive target / deleted zone / student already gone → request canceled + 409. A student leaving the organization or moved by an accepted transfer cancels its other pending requests.
- **Realtime publisher** (`src/core/events/realtime-events.ts`): `publishRealtime([...])` after the commit only, never throws; events `student:attendance` and `transfer:request` carry their audience (organizationId, parentIds). Phase 2 uses a no-op publisher; Phase 4 plugs Socket.IO in with `setRealtimePublisher`.
- **Push**: `absent`, `arrivedHome`, `transferRequest` are visible (ar/en in `src/config/push-messages.ts`); data gains `referenceId`; null values are "".

## Contract v1.3 — Phase 3: Financial Departments, Bracelet, Wallets, Payouts, Financial App
- **Tables** (`prisma/schema/financial.prisma`): `financial_departments` (phone unique, bcrypt password, `is_outsource`, `logo`, `available_balance`/`pending_payout` DECIMAL(12,2); organization `Restrict`), `department_transactions` (sale|payoutHold|payoutRejected, signed amount, `reference_id`), `product_categories`, `products` (`is_active`), `product_variations` (`price`, `is_active`), `purchases` + `purchase_items` (snapshots of category/product/variation names, unit price, line total, `position`), `wallet_transactions` (charge|purchase; `payment_id` unique = paymentReference; `purchase_id` unique), `purchase_blocks` (unique `(parent_id, student_id, target_key)`), `payouts` (pending|approved|rejected, `requested_by` organization|department, `note`, `reject_reason`, `decided_at`, `decided_by_admin_id`), `audit_logs`. `students` gains `wallet_balance` (default 0; `bracelet_nfc_id` was dropped in v1.5). `TokenPanel` + `financial`. Migration `20261209110000_financial_wallets` (existing rows kept).
- **Organization (`/api/organization`)**: `/financial-departments` CRUD (§6.1; `can("financial_departments", …)`; Base64 logo; password hashed, optional on PUT; response has `wallet`; `isOutsource` change → `409` while a payout is pending; DELETE → `409` with products, a balance > 0 or a pending payout). `GET|POST /financial-departments/:id/payouts` (`can("payouts","view"|"create")`; non-outsource only, else `403`; amount > availableBalance → `400`; amount moves to pendingPayout, `requestedBy = organization`). Students: read-only `walletBalance` (v1.5: no bracelet field).
- **Super admin (`/api/superadmin`)**: `GET /payouts` (`status`, `organizationId`), `POST /payouts/:id/approve` (`409` if not pending), `POST /payouts/:id/reject { reason }` (`409` if not pending; amount returns to availableBalance with a `payoutRejected` row). `can("payouts","view"|"update")`.
- **Financial app (`/api/financial`, panel `financial`)**: token `{ sub: department id, panel: "financial", organizationId }` (organizationId re-read from the DB on every request; inactive organization → 401). `POST /login` (rate-limited, generic 401), `POST /logout` (revokes), `GET|PUT /profile` (strict; `isOutsource` → 400), `GET /dashboard` and `GET /reports` (both dates required), `/categories` CRUD (`409` in use), `/products` CRUD with the variations sync (a sold variation or product → `409`), `POST /pay` (Idempotency-Key required), `GET /wallet`, `GET /wallet/transactions`, `GET|POST /payouts` (outsource only, else `403 "The organization requests payouts for this department"`).
- **Department scope**: `forDepartment(departmentId)` (`src/prisma/department-scope.ts`) scopes categories, products, purchases, department transactions and payouts; another department's id → `404`. `FinancialDepartment` is tenant-scoped in `forTenant()`.
- **/pay** (`src/modules/purchases/`): ONE transaction. Check order: body `400`, studentCode `404` (unknown or another organization), Pro plan `403`, blocked (any linked parent) `403`, inactive or foreign variation `400`, insufficient balance `400`. The wallet debit is a conditional `updateMany … walletBalance >= total` (never overdrawn); the sale credits the department; ledger rows, audit rows and the stored idempotent response commit together.
- **Parent (`/api/parents`, all behind `requireProPlan("financial")`)**: `GET /wallet`, `POST /wallet/charge` (`PaymentVerifier`, Idempotency-Key optional, a paymentReference is never reused → `409`), `GET /wallet/transactions`, `GET /departments`, `GET /departments/:id/products` (`isBlocked`), `GET /departments/:id/categories`, `GET|POST /blocks`, `DELETE /blocks/:id`, `GET /purchases`.
- **Audit**: `auditRepository.write(tx, actor, entries)` in the same transaction for every money movement (`wallet.charge`, `wallet.purchase`, `department.sale`, `payout.request|approve|reject`, `department.payoutHold|payoutApproved|payoutRejected`). Decimals stored as "12.50". Never secrets or card data.
- **Reconcile**: `npm run reconcile` (`scripts/reconcile.ts`, read-only) checks every department balance against its ledger and pending payouts, and every student wallet against its wallet transactions. Prints mismatches with ids; exit 0 clean, 1 mismatch, 2 error.
- **Tests**: `test/helpers/fake-finance-db.ts` (in-memory Prisma fake with interleaved transactions, unique indexes, cascades, rollback) covers /pay concurrency, the payout state machine, department isolation, the Pro gate, blocks, money precision and reconcile.

## Contract v1.3 — Phase 4: Socket.IO Live Tracking, Multi-Instance Readiness
- **Server** (`src/realtime/`): `socket.io@4.8.4` (exact pin) on the same HTTP server (`src/server.ts`), path `/socket.io`, CORS from `CORS_ORIGINS`, 16 KB max message; graceful shutdown stops publishing and closes Socket.IO (which closes the HTTP server). `createRealtimeServer(httpServer, opts)` (`socket-server.ts`), rooms in `rooms.ts`, `SocketIoRealtimePublisher` (`socket-io-publisher.ts`) is the ONLY class that emits.
- **Handshake**: `{ auth: { token } }` (raw or `Bearer …`) verified by `verifyAccessToken` (`auth.middleware.ts`), the same function as the HTTP `authenticate` (HS256, expiry, revoked jti, account exists, active organization). Invalid → `connect_error` with `data.status` 401/403. Rooms: organization owner or role with `trips` `view` (`hasPermission`, same rule as `can`) → `organization:{organizationId}` (others connect, receive nothing); parent → `parent:{parentId}`; driver/coordinator → none; internal: every socket → `session:{jti}` and `user:{panel}:{id}`, every organization-bound socket (users, drivers) → `org-members:{organizationId}`. Super admin / financial → 403.
- **Hardening**: handshake limit 30 / min per IP (`HandshakeLimiter`, before any token check, `429 "Too many connection attempts, please try again later"`, IP from `expressClientIp(app)` = Express `req.ip` with `TRUST_PROXY`); at most 5 open sockets per account (`enforceSocketCap`: `fetchSockets` on the user room, the oldest by `connectedAt`/`seq` disconnected); organization `active` → `inActive` (super admin PUT) → `disconnectOrganizationSockets(id)` → `RealtimeEventPublisher.disconnectOrganization` (required on the interface, no-op default). Last parent unlinking a child cancels its pending transfer requests (`parentsRepository.unlinkChild`, one transaction). Tests: `test/realtime/socket-hardening.test.ts`, `test/modules/transfers/transfers.service.test.ts`.
- **Publisher rule**: business code calls `publishRealtime([...])` after the commit and never imports socket.io. `RealtimeEventPublisher.wants?(name)` gates events that need audience queries (`realtimeWants`): the no-op publisher triggers no queries. Events: `trip:location`, `trip:status` (organization room + parents with an active `includesTracking` subscription), `student:attendance`, `transfer:request` (parent rooms, no Pro check), `session:revoked` (internal: `revokeSession` → `disconnectSockets` for that jti).
- **Trip events** (`src/modules/realtime/`): `publishTripStatus(runId, stop)` after start (morning: stop 1 `approaching`; afternoon: nulls), end (nulls), arrive (`arrived`), complete (`completed`), boarding save (`arrived`), arrived-home (nulls); audience, `tripStatus` and `currentPickupPointId` are read in the background after the commit (`tripRealtimeRepository`, one query for the parents: no N+1). `acceptLocationUpdate` validates `{ tripId, lat -90..90, lng -180..180 }` (strict), requires the run to be assigned to the caller, inProgress, organization active; acks `{ ok: true }` / `{ ok: false, message }`; the location is never stored. Per-connection limit: 1 event per second (`socket.data`).
- **Every trip event** carries `tripId` = `trip_run.id` and `scheduleId` = `trip.id`; `student:attendance` too. Contract for the apps: `docs/SOCKET_EVENTS.md`.
- **Env**: `SOCKET_ADAPTER` (default `memory`); any other value stops the server at startup ("not implemented yet"). No Redis dependency.
- **Multi-instance** (`docs/SCALING.md`): Socket.IO Redis adapter + sticky sessions (or websocket only), shared rate-limit store, shared uploads storage, same push config everywhere. Jobs: push worker (claim + lease fence, fixed in Phase 4), daily cleanups (idempotent deletes), lazy run generation (unique `(trip_id, date)` + `skipDuplicates`), Paymob callbacks (unique transaction id) are all safe on two instances; no advisory lock was needed.
- **Tests**: `test/realtime/socket-server.test.ts` (real server + `socket.io-client@4.8.4`: handshake rejections, rooms and isolation, location acks and rate limit, tracking-only delivery, attendance/transfer without a plan, logout disconnect, nothing emitted for a failed transaction, `SOCKET_ADAPTER` startup check), push lease fence in `test/modules/parents/push.test.ts`. e2e section 10 drives a live trip over HTTP and checks the socket events.

## Organization Self-Service (extension, not in contract v2)
- **Endpoints** (`/api/organization`, `x-extension: true`, `docs/CONTRACT_EXTENSIONS.md` §6): `PUT /profile` (owner token only: `sub === organizationId`, checked BEFORE validation → `403 "Only the organization owner can edit the profile"`), `GET|PUT /account` (the caller's own account; no `can()`).
- **Module** `src/modules/org-account/` (schema, repository, service); controllers `profile.controller.ts` (get, ownerOnly, update) and `account.controller.ts`; routes `profile.routes.ts`, `account.routes.ts`. Every query is scoped by the token's `organizationId` (sub-admin: `admin.findFirst/updateMany` on `{ id, organizationId }`); ids never come from the body.
- **Profile**: optional `name`, `nameAr`, `phone`, `address`, `addressAr`, `logo` (§0.6: omitted/null keeps; FileUpload replaces, old file deleted after the save, the new one removed if the save fails), `password`. Not editable (`email`, `status`, `planId`, `cityId`, `countryId`, `orgTypeId`, `orgCollectCash`, `cuttingDate`, `dueDuration`, `collectDate`) → `400` with that `errors[].field` (`z.never()`); unknown keys → `400`. Response = the `GET /profile` object.
- **Account**: sub-admin `name`, `email`, `password`; owner `email`, `password` (`name` → 400). Response `{ id, name, email, isOwner, roleId, roleName, roleNameAr }` (owner: role fields null). `roleId`, `organizationId`, `id` → 400. Email unique across organizations AND admins → `409` (checked, plus P2002 on the write).
- **Password**: min 6; `currentPassword` required (missing → 400 field `currentPassword`; wrong → 400 "Current password is incorrect"); bcryptjs; never returned. The current token stays valid (provisional).
- **Tests**: `test/panels/org-account-routes.test.ts` (real Express app, in-memory organizations/admins with unique emails, faked file storage).

## Contract v1.4 — School Plan Select, Payment Methods, Parent Plan Payments
- **§10 School plan**: `GET /api/superadmin/plan/select` (`can("plans","view")`, decided; `[{ id, name, nameAr }]`, unpaginated, before `/plan/:id`). `POST /organization`: `planId` required (missing/unknown → `400` field `planId`); `PUT`: optional, `null` → `400`. The column stays nullable (older rows); `generate-invoice` keeps its `409` without a plan; `DELETE /plan/{id}` → `409` while in use.
- **§11 Payment methods** (`src/modules/payment-methods/`, `/api/superadmin/payment-methods`, `can("payment_methods", …)`): table `payment_methods` (`type` manual|integration, `environment` test|live, `is_default` + `default_slot` (true or NULL, UNIQUE: two defaults are impossible; a lost race retries), `secret_key_encrypted`, `hmac_encrypted`, `public_key`, `integration_id`, `callback_url`). Secrets are AES-256-GCM (`src/core/utils/secret-box.ts`, key `PAYMENT_SECRETS_KEY` = 32 bytes base64, random IV + auth tag, `v1.<iv>.<tag>.<ct>`), write-only: responses carry `hasSecretKey`/`hasHmac`, never the values (not in logs, audit, errors or tests). PUT without them or with `""` keeps them. Manual: gateway keys → `400` per field, `isDefault` false. Integration: every gateway field required, `callbackUrl` absolute http(s). `type` immutable (`400`). DELETE → `409` while a pending/processing payment uses it.
- **§11.5 Parent plan payments** (`src/modules/parent-payments/`): `GET /api/parents/payment-methods` (active only, no secrets). `POST /api/parents/subscribe { parentPlanId, paymentMethodId, receipt }` → `201 { paymentId, status, amount, paymentMethod, receipt, subscription: null }` (+ additive `checkout` for integration). Manual: `pending` + receipt image (jpeg/jpg/png only, PDF → `400`), no subscription. Integration: `processing`, Paymob intention with THAT method's decrypted credentials. The plan is snapshotted on the payment (`plan_name`, `duration_days`, flags). Subscription objects no longer return `paymentReference` (the stored `payment_id` stays).
- **Super admin** (`/api/superadmin/parent-payments`, `can("parent_payments", view|update)`): list (subscription payments only; `page`, `limit`, `status`, `type`), `POST /:id/approve` (pending manual only, else `409`; parent row locked; `409` if already subscribed, payment stays pending; one transaction: approved + subscription from today), `POST /:id/reject { reason }` (pending manual only; parent row locked too). Conditional updates on `status = pending`; `decided_at`, `decided_by_admin_id` stored. Both create a `paymentApproved` / `paymentRejected` notification + push outbox rows in the same transaction (`createPaymentNotification`, `src/services/notifications/parent-notifications.ts`), then `kickPushDispatch()`.
- **Callback** (`src/modules/payments/paymob-callback.service.ts`): `POST /api/payments/callback` (alias `/api/payments/paymob/processed`), public, 64 KB. Payment from `merchant_order_id` (untrusted) → its method's stored HMAC (HMAC-SHA512, 20 documented fields, `timingSafeEqual`). Invalid/unknown → `400 { message, errors: [] }`, no change. Success + matching amount/currency + inquiry confirmation (only when the method has an `apiKey`; no warning without one) → ONE transaction: `paid` and, for a plan, the subscription (today in `APP_TIMEZONE` + `durationDays`). Declined → `failed`. Duplicate → no-op. Already subscribed → the active subscription is extended by the paid plan's `durationDays` (`subscriptionsRepository.extendEndDate`, conditional on the endDate read under the lock; `claimedRef` = that subscription). No notification for gateway results.
- **Wallet charge**: `POST /api/parents/payments` is wallet-only (`purpose: subscription` → `400`); gateway = default active integration method, else the only one, else `409`; same callback. `POST /wallet/charge` still claims by `paymentReference` (§9.2); the trusting verifier only outside production.
- **Paymob adapter** (`src/services/paymob/paymob-client.ts`): no env access; `createIntention(credentials, input)` and `getTransaction({ baseUrl, apiKey }, id)`; `setPaymobClient` in tests.
- **Env**: `PAYMENT_SECRETS_KEY` only (required in production, random in tests, warning in development). Removed: `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_INTEGRATION_IDS`, `PAYMOB_NOTIFICATION_URL`, `PAYMOB_ENABLED`, `ALLOW_UNVERIFIED_PAYMENTS`, then `PAYMOB_API_KEY`, `PAYMOB_BASE_URL`, `PAYMOB_CHECKOUT_URL`, `PAYMOB_REDIRECTION_URL` (`test/config/removed-env.test.ts` greps `src/` and `scripts/` for them). The Paymob hosts are constants (`PAYMOB_API_ORIGIN`, `PAYMOB_UNIFIED_CHECKOUT_PAGE`): the server never calls an admin-supplied host.
- **Method extension fields**: `apiKey` (Paymob account API key for the inquiry; AES-256-GCM like `secretKey`/`hmac`, write-only, `hasApiKey` in responses, omitted or `""` on PUT keeps it) and `redirectionUrl` (absolute URL, https in production, returned to the super admin, `null` clears it, sent with the intention). Manual methods reject both (`400`). Credentials are read from the database and decrypted for every gateway call (never cached), so a settings change applies without a restart. Migration `20261209140000_payment_method_api_key_redirect`.
- **Migrations** `20261209120000_payment_methods_org_plan` (additive: new table, new payment columns, status enum extended; existing rows kept) and `20261209130000_payment_notifications` (`parent_notifications.student_id` nullable, alert types `paymentApproved` / `paymentRejected`).
- **Payment notifications** (extension): `parent_notifications.student_id` is nullable; a payment notification is listed by `GET /notifications` without a `studentId` filter and excluded with one (`studentName` null). `GET /api/parents/payments/{id}` returns `paymentMethod { id, name, type }`, `rejectReason` (null unless rejected) and `decidedAt`, for wallet and plan payments, owner only (`404`). Push text uses the plan name from the payment snapshot.
- **Tests**: `test/modules/payment-methods/`, `test/modules/parent-payments/`, `test/modules/payments/`, `test/core/utils/secret-box.test.ts`, `test/modules/plans/`, `test/modules/parents/payment-notifications.test.ts`, `test/services/notifications/push-payload-payments.test.ts`, `test/panels/phase1-routes.test.ts` (fake `PaymobClient`, in-memory `FakeMoneyDb` with the `default_slot` unique index checked at commit).

## Contract v1.5 — Bracelet Pay by studentCode
- **Source**: `docs/API_CONTRACT.md` (converted from `docs/KIDSERO_API_Contract-10.docx`). The source .docx repeats, in every plain run, the Markdown of the text before it; the conversion removes that repetition.
- **§14A.1 Student**: no bracelet field. `braceletNfcId` is removed from student create, update and responses (an old client sending it is ignored, like other unknown keys on the student bodies). `studentCode` stays server-generated, unique, read-only; `walletBalance` unchanged. The bracelet is programmed with the studentCode as plain NDEF text.
- **§14A.2 `POST /api/financial/pay`**: body `{ studentCode, items }` (strict: `braceletNfcId` → `400`). The student is found by `studentCode` AND the department's organization (`purchasesRepository.findStudentByCode`); unknown or another organization → `404 "Student not found"`. Every other §8.5 rule and the check order are unchanged.
- **Migration** `20261209151922_bracelet_student_code`: drops `students.bracelet_nfc_id` and its unique index (bracelets programmed with an old id must be reprogrammed with the studentCode).
- **Tests**: `test/modules/students/student-bracelet.test.ts`, `test/modules/purchases/purchases.service.test.ts` (studentCode lookup, trim, old key 400, 404 message), `test/panels/phase3-routes.test.ts`.

## Contract v1.6 — Import, Alternative Phone, Daily Limit, Invoice Note
- **Source**: `docs/API_CONTRACT.md` §15–18 (converted from `docs/KIDSERO_API_Contract-10.docx`). It is the only contract file; older versions are in the git history. v1.7 (§19–24, Aboneh): see below.
- **Migration** `20261215171500_contract_v16` (additive): `parents.alternative_phone`, `invoices.note`, `purchases.status` (accepted|rejected, default accepted) + `reject_reason`, `students.daily_purchase_limit`, `vehicles.license_image` nullable.
- **§15 Import** (`src/modules/imports/`): `POST /{resource}/import { rows }` (1–500), permission `create` of the resource. Organization: students, drivers, coordinators, vehicles, pickup-points, admins. Super admin: country, city, organization/type, vehicle/type, organization, admin. Row schema = the create schema without its file keys, strict; each row goes through the normal create service, one after the other. Response `200 { created, failed: [{ row, errors }] }`, `row` starts at 1. Imported drivers and vehicles have `licenseImage: null` until edited (the create endpoints still require it).
- **Excel template + upload** *(extension, `docs/CONTRACT_EXTENSIONS.md` §10)*: `GET /{resource}/template` next to every `/import` (before `/:id`, same `create` permission) and `POST /{resource}/import { file }` (FileUpload, .xlsx, 2 MB) as an alternative to `{ rows }`. Columns are defined once in `imports.columns.ts` (a test keeps them equal to `importRowSchemas`); list columns show names, and `imports.options.ts` turns a label, a name (en/ar) or an id into the id for both file and JSON rows. `imports.workbook.ts` (exceljs) builds and reads the file; keep its unpacked-size check and `ignoreNodes` (untrusted files).
- **§16 Alternative phone**: parent signup and `GET|PUT /profile`; optional, not unique, never a login, `null` clears it, equal to `phone` after the change → `400`.
- **§17 Daily limit** (`src/modules/purchase-limits/`): `GET|PUT /api/parents/purchase-limits` (Pro financial, linked child). `spentToday` = accepted purchases of the `APP_TIMEZONE` day in every department. `/pay` locks the student row as the FIRST statement of its transaction, and checks the limit after the items and before the balance. `AppError.data` carries the extra `data` of the error body.
- **Rejected purchases**: Purchase blocked, Daily limit exceeded and Insufficient balance roll the payment back, then store a `rejected` purchase in its own transaction (a failure there is only logged). The Idempotency-Key stays unused. Every money total (dashboard, reports, reconcile, spentToday) must filter `status = accepted`. `GET /api/parents/purchases` lists both, with `status` and `rejectReason`.
- **§18 Invoice note**: optional body `{ note }` on generate-invoice (max 1000, blank → null); `note` in every invoice object.
- **v1.5 corrections**: wallet charge stores its real response under the Idempotency-Key, and only after the gateway accepted it; a wallet payment decision notification carries the child (`studentId`) and its own push text; `GET /api/superadmin/subscribers` needs `plans` view (the `/plans` and `/assign-plan` extensions keep `subscribers`).
- **Student codes**: the latest code is found by length then text, so codes continue correctly after `STU-9999`.
- **Tests**: `test/modules/imports/`, `test/modules/purchase-limits/`, `test/modules/parents/alternative-phone.test.ts`, `test/modules/invoices/invoice-note.test.ts`, `test/panels/phase3-routes.test.ts`.

## Contract file 9 — Signup Without Children, Photo Link, Scan / Pay / Reject
- **Source**: `docs/API_CONTRACT.md` §4.1, §4.5, §8.5, §16 (from `docs/KIDSERO_API_Contract-10.docx`). The signup table still lists `studentCodes`; the text (no child at signup) wins.
- **Signup** links no child; an old client's `studentCodes` is ignored. **`POST /api/parents/children`** `{ students: [{ studentCode, studentImage }] }` is the only way to link: photo required per child, errors on field `students` (or `students.<i>.studentImage`). Photos are saved first, then `parentsRepository.linkChildren` locks the student rows and writes links + `student_image` in one transaction; replaced files are deleted after the commit, new ones when it fails.
- **Bracelet** (`/api/financial/pay`): `POST /scan` (read only, returns the student with `studentImage`), `POST /` (unchanged charge; the response gains `status` and `student.studentImage`), `POST /reject` (no money, no purchase; `braceletUsedByOther` notification + push for every linked parent, trip fields and `referenceId` null).
- **Migration** `*_bracelet_used_by_other` (additive: alert type).
- **Template path**: the contract names `GET /{resource}/import-template`; by decision the API keeps `GET /{resource}/template` (`docs/CONTRACT_EXTENSIONS.md` §10).
- **Tests**: `test/modules/parents/link-children.test.ts`, `test/modules/purchases/purchases.service.test.ts`, `test/panels/phase3-routes.test.ts`.

## Contract file 10 — Organization Logo on the Home Screens
- **Source**: `docs/API_CONTRACT.md` §18 "Organization logo on the home screens" (the only change from file 9). No branding endpoint, no migration.
- `organization { id, name, nameAr, logo }` (`organizationBrandSelect` / `formatOrganizationBrand`, `src/modules/organizations/organization-brand.ts`): every child of `GET /api/parents/home` and `/children` (the child's school, `null` without one, never the Aboneh), `GET|PUT /api/drivers/profile`, and the financial login user and profile (which gain `logo`). `organizationName` / `organizationNameAr` stay.
- **Tests**: `test/modules/parents/parents.test.ts`, `test/modules/drivers/driver-profile.test.ts`, `test/panels/phase3-routes.test.ts`.

## Contract v1.7 — Aboneh
- **Source**: `docs/API_CONTRACT.md` §19–24. Migration `20261215171600_contract_v17_aboneh` (additive; also inserts the built-in organization type `code = aboneh`).
- **Model**: an Aboneh is an organization whose `orgType.code` is `aboneh`. Students stay in their school (`students.organizationId`) and ride the Aboneh through an `aboneh_subscriptions` row with status `accepted`. `riderOfOrganizationWhere` (`src/modules/aboneh/aboneh-membership.ts`) is the only definition of "rides with this organization" (attendance, notifications, tracking, dashboard); `schoolOrganizationWhere` is the only "schools only" filter (a normal type has a NULL code, so never use a plain `NOT`).
- **Guards**: `abonehOnly` / `schoolOnly` (`src/core/middlewares/org-kind.middleware.ts`, `req.user.orgTypeCode` read from the DB on every request), placed before `can()`. Assignable permissions depend on the kind (`ABONEH_PERMISSIONS`).
- **§19 Super admin** `/aboneh` CRUD; `/organization` never lists, returns or creates one; the built-in type cannot be changed or deleted (`409`).
- **§20 Aboneh dashboard**: `/subscription-requests`, `/drivers/:id/wallet` (POST: optional Idempotency-Key, audit `driver.revenue`), `/ride-offers`. Trips take `price` (required on create; `400` on a school trip). Trip `students[]` only sets pickup points: subscribers left out of the list stay.
- **Seats**: a seat is a `trip_students` row. Everything that fills one locks the trip row as the FIRST statement (`lockTrip`), so a trip never exceeds its vehicle.
- **§21–22 Parent**: `/aboneh`, `/aboneh-subscriptions`, `/ride-offers` (an open offer is `closed` once its date passed). No Pro check.
- **§23** (`src/modules/school-bus-requests/`): a school adding a child who rides Aboneh creates a pending request and a `schoolBusRequest` notification for every linked parent, and no seat. The trip lists the child as `pendingParent`, and a refused one in `removedStudents` with the fixed reason. NEVER show a school anything about the Aboneh.
- **Tests**: `test/modules/aboneh/`, `test/modules/school-bus-requests/`, and `npm run e2e:aboneh` (real server and database, including concurrent accepts).
