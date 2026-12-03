# Kidsero API — Project Rules

## Routes Structure (applies to the whole project)
- Each panel (`superadmin`, `organization`, `driver`, `parent`) has `src/panels/<panel>/routes/` with one file per module (`<module>.routes.ts`), using paths relative to the mount point (`"/"` and `"/:id"`).
- `src/panels/<panel>/routes/index.ts` mounts all module routers (e.g. `router.use("/role", roleRoutes)`).
- `src/panels/<panel>/<panel>.routes.ts` stays tiny: unauthenticated `POST /login` first (with `loginRateLimiter`), then `authenticate` + `requirePanel("<panel>")` once, then the protected `routes/index.ts` router.
- Static paths (`/permissions`, `/types`, `/history`, `/existing`, `/add-existing`, `/invoice/:orgId`, `/generate-invoice/:orgId`, etc.) MUST be registered BEFORE `/:id`.
- Controllers stay in `src/panels/<panel>/controllers/`, one per module.

## Architecture & Cleanup Rules
- `src/modules/<name>/` holds business logic once (`schema`, `repository`, `service`).
- Shared features (`roles`, `admins`, `zones`, `invoices`, `dashboard`) use one service taking `organizationId | null`.
- Never create `.gitkeep` files inside `src/`. Keep `uploads/.gitkeep`.
- `organizationId` ALWAYS comes from the JWT (`req.user.organizationId`), never from `req.body` or `req.query`.
- Always run `npx tsc --noEmit` and `npm test` after changes.

## Trip PUT Update Rule
- If any run of the trip is `inProgress` or `finished`, changing `frequency`, `repeatType`, `startDate`, or `rideType` returns `409`.
- Moving `endDate` before the last `inProgress`/`finished` run returns `409`. Moving `endDate` earlier than existing `notStarted` runs marks those runs as `canceled` (never hard-delete). Moving `endDate` later generates only the new runs after the last existing run.
- Changes to `driverId`, `coordinatorId`, `vehicleId`, `routeId`, `students`, and `startTime` apply only to `notStarted` runs; `inProgress`, `finished`, and `canceled` runs are never modified.

## Questions for the team
- **Invoice amount formula** *(provisional)*: `max(0, students - freeStudentLimit) * pricePerStudent + max(0, vehicles - freeVehicleLimit) * pricePerVehicle`, with plan values snapshotted at generation time.
- **Plan assignment to organizations** *(provisional)*: Nullable `organizations.planId` (not in contract); `generate-invoice` returns `409` if no plan is assigned.
- **Double-booking on trips**: Should creating/updating a trip reject (`409`) when a `driverId`, `coordinatorId`, or `vehicleId` already has a non-canceled run on the same `date` and `startTime`? (Contract §2.14 is currently silent; not implemented.)
- **Overlapping invoice periods**: Should `POST /organization/generate-invoice/{orgId}` reject (`409`) if an invoice already exists for an overlapping `[startDate, endDate]` period for the same organization? (Contract §1.10 is currently silent; not implemented.)
- **Student pickup-point assignment on POST/PUT trips** *(provisional)*: `POST` and `PUT /api/organization/trips` accept an optional `pickupPointId` inside each `students[]` item, validated to belong to the trip's route (`400` otherwise) and stored in `trip_students`. Students without a `pickupPointId` are omitted from stop alerts.
- **Organization `/trips/{id}/track` and `/trips/{id}/alerts` run selection** *(provisional)*: `{id}` is `trip.id`; the endpoint selects the `inProgress` run if one exists, otherwise today's run (`APP_TIMEZONE = Africa/Cairo`). `track` returns `409` if that run is `notStarted`.
- **Parent notifications are stored, not pushed** *(provisional)*: the contract has no device token or push step, so `parent_notifications` rows are only stored and read through `GET /api/parents/notifications`. No Firebase, SMS or sockets.
- **Student transfer between organizations** *(provisional)*: `POST /students/add-existing` may move a student out of another organization. `409` if the student is on a trip of the old organization that has an `inProgress` run. Otherwise, in the same transaction, the student is removed from the old organization's trips that have no `finished` or `inProgress` run (`trip_students` rows deleted); rows on trips with a finished run stay as history. Consequence to confirm: a repeating trip of the old organization that already has a finished run keeps the student for its future runs (the old org's driver app still lists the student). Parent notifications and the parent home only use the student's CURRENT organization, so the parent is not notified by the old organization's bus.
- **Complete at the child's own stop** *(provisional)*: literal reading of §4.7 — `complete` at the child's own stop creates no parent notification (`stopUpdated` is only for "any other stop").
- **Trip id in the parent app** *(provisional)*: `GET /api/parents/home` trip `id` and `GET /api/parents/notifications` `tripId` are the `trip_run.id` (same as the driver app). The parent home lazily creates today's run of unlimited repeating trips (same idempotent generation as the driver app).
- **Students without `pickupPointId`** *(provisional)*: they get no parent notifications (and stay out of stop alerts).
- **Delete-from-org with active trips** *(provisional, contract silent)*: `DELETE /students/{id}` returns `409` while the student is on a trip of this organization that is not canceled and still has a `notStarted`/`inProgress` run (or is an unlimited repeat). Rows on finished trips stay as history. Before v2 any trip assignment blocked the delete.
- **Parent home / children trip selection** *(provisional)*: canceled runs are not listed. `GET /children` `pickupPointId` is the child's stop on the earliest (by `startTime`) of today's trips when there are several.

## Pickup-Point Tracking (v1.2)
- **Tables**: `trip_students.pickup_point_id` (nullable FK), `trip_run_pickup_points` (snapshot per run on start; unique `(run_id, pickup_point_id)` and `(run_id, order)`), `trip_alerts`, `trip_alert_students`.
- **Driver endpoints** (`/api/drivers`): `GET /trips/:id/track`, `GET /trips/:id/alerts`, `POST /trip/pickup-point/arrive`, `POST /trip/pickup-point/complete`.
- **Org endpoints** (`/api/organization`, read-only `can("trips", "view")`): `GET /trips/:id/track`, `GET /trips/:id/alerts`.

## Contract v2 — Global Students & Parent App
- **Students (§2.8)**: one person platform-wide. `students.organization_id`, `grade`, `classroom`, `zone_id` are nullable (the placement in the current organization). `studentCode`, `name`, `studentImage`, `parentNum` belong to the person; `studentCode` is generated once and never changes.
- **Org endpoints (`/api/organization/students`)**: `GET /existing?search=` (students NOT in this org; name or exact `studentCode`; `can("students","view")`), `POST /add-existing` (`can("students","create")`), `DELETE /:id` removes the student from this org only. Both static paths are registered before `/:id`.
- **Unscoped access**: only `src/modules/students/student-identity.repository.ts` reads/writes students across organizations (existing search, add-existing, remove-from-org). Everything else stays on `forTenant()`.
- **Tables**: `parents` (phone unique), `parent_students` (unique `(parent_id, student_id)`; a student can have many parents), `parent_notifications` (`alert_type` `driverComing|arrived|stopUpdated`; indexes `(parent_id, created_at)` and `(student_id)`). `revoked_tokens.panel` gains `parent`.
- **Parent endpoints (`/api/parents`, panel `parent`)**: `POST /signup`, `POST /login` (both rate-limited, `security: []`), `POST /logout`, `GET|PUT /profile`, `GET|POST /children`, `DELETE /children/:studentId`, `GET /home`, `GET /notifications`.
- **Notification rules (§4.7)**: created inside the trip start / arrive / complete transactions, one row per linked parent, only for students of the trip with a `pickupPointId` who are currently in the trip's organization. start → `driverComing` for stop-1 children; arrive at k → `arrived` (stop k), `driverComing` (stop k+1, `pickupPointId` = stop k), `stopUpdated` (others); complete at k → `stopUpdated` for every other child. Organization alerts (`trip_alerts`) are unchanged and independent.
