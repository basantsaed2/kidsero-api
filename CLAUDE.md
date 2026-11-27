# Kidsero API — Project Rules

## Routes Structure (applies to the whole project)
- Each panel (`superadmin`, `organization`, `driver`) has `src/panels/<panel>/routes/` with one file per module (`<module>.routes.ts`), using paths relative to the mount point (`"/"` and `"/:id"`).
- `src/panels/<panel>/routes/index.ts` mounts all module routers (e.g. `router.use("/role", roleRoutes)`).
- `src/panels/<panel>/<panel>.routes.ts` stays tiny: unauthenticated `POST /login` first (with `loginRateLimiter`), then `authenticate` + `requirePanel("<panel>")` once, then the protected `routes/index.ts` router.
- Static paths (`/permissions`, `/types`, `/history`, `/invoice/:orgId`, `/generate-invoice/:orgId`, etc.) MUST be registered BEFORE `/:id`.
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
