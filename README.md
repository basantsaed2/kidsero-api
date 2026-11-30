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

## Folder Structure
```text
prisma/
  schema/                # Multi-file MySQL schema & indexes
  seed.ts                # Idempotent seed (Super Admin role/user + Settings singleton)
src/
  config/                # env.ts (Zod-validated), constants.ts (permissions, defaults, timezone)
  core/
    errors/              # AppError classes (400/401/403/404/409)
    middlewares/         # authenticate, requirePanel, can, validate, rate-limit, errorHandler
    utils/               # response envelope, pagination, file-storage (Base64 -> uploads/)
  modules/               # Shared business logic (schema, repository, service) across 19 modules
  panels/
    superadmin/          # controllers/ + routes/ + superadmin.routes.ts
    organization/        # controllers/ + routes/ + organization.routes.ts
    driver/              # controllers/ + routes/ + driver.routes.ts
  prisma/                # Prisma client + tenant.extension.ts (forTenant)
  app.ts                 # Express app setup
  server.ts              # HTTP server + graceful shutdown (SIGTERM/SIGINT)
uploads/                 # Local file storage (git-ignored except .gitkeep)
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
npm test
```

## Production Notes
- `NODE_ENV=production` requires:
  - `JWT_SECRET` at least 32 characters (non-placeholder).
  - `CORS_ORIGINS` non-empty comma-separated allowlist.
  - Set `TRUST_PROXY=1` (or hop count) if running behind Nginx/load balancer.
- Expired `revoked_tokens` rows can be pruned periodically via `authRepository.cleanupExpiredRevokedTokens()`.

## Questions for the Team
- **Invoice amount formula** *(provisional)*: `max(0, students - freeStudentLimit) * pricePerStudent + max(0, vehicles - freeVehicleLimit) * pricePerVehicle`, with plan values snapshotted at generation time.
- **Plan assignment to organizations** *(provisional)*: Nullable `organizations.planId` (not in contract); `generate-invoice` returns `409` if no plan is assigned.
- **Double-booking on trips**: Should creating/updating a trip reject (`409`) when a `driverId`, `coordinatorId`, or `vehicleId` already has a non-canceled run on the same `date` and `startTime`? (Contract §2.14 is currently silent; not implemented.)
- **Overlapping invoice periods**: Should `POST /organization/generate-invoice/{orgId}` reject (`409`) if an invoice already exists for an overlapping `[startDate, endDate]` period for the same organization? (Contract §1.10 is currently silent; not implemented.)
- **Student pickup-point assignment on POST/PUT trips** *(provisional)*: `POST` and `PUT /api/organization/trips` accept an optional `pickupPointId` inside each `students[]` item, validated to belong to the trip's route (`400` otherwise) and stored in `trip_students`. Students without a `pickupPointId` are omitted from stop alerts.
- **Organization `/trips/{id}/track` and `/trips/{id}/alerts` run selection** *(provisional)*: `{id}` is `trip.id`; the endpoint selects the `inProgress` run if one exists, otherwise today's run (`APP_TIMEZONE = Africa/Cairo`). `track` returns `409` if that run is `notStarted`.

## Pickup-Point Tracking (v1.2)
- **Tables**: `trip_students.pickup_point_id` (nullable FK), `trip_run_pickup_points` (stop snapshot per run created on start), `trip_alerts`, `trip_alert_students`.
- **Driver App (`/api/drivers`)**: `GET /trips/:id/track`, `GET /trips/:id/alerts`, `POST /trip/pickup-point/arrive`, `POST /trip/pickup-point/complete`.
- **Organization Panel (`/api/organization`, read-only)**: `GET /trips/:id/track`, `GET /trips/:id/alerts`.
