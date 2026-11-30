# KIDSERO API CONTRACT (v1.1)

This contract is final. All decisions taken in the meeting are listed at the end. The only pending item is marked **[PENDING]**.

---

## 0. Global Conventions

### 0.1 Base URLs

| App | Base path |
| --- | --- |
| Super Admin panel | `/api/superadmin` |
| Organization (Org Admin) panel | `/api/organization` |
| Driver/Coordinator mobile app | `/api/drivers` |

All endpoint paths below are relative to the base path of their section.

### 0.2 Headers

| Header | Value | When |
| --- | --- | --- |
| `Content-Type` | `application/json` | **All** requests, including creates/updates that contain images or files (see 0.6) |
| `Authorization` | `Bearer <token>` | All endpoints except `/login` |

> Images and documents are **never** sent as `multipart/form-data`. They are embedded in the JSON body as **Base64** (section 0.6).

### 0.3 Response envelope

Every response uses this shape:

```json
{
  "message": "success",
  "data": {}
}
```

- `data` is an **object** for single resources, and an **array** for lists (see 0.4 for the paginated form).
- For POST, PUT and DELETE, `data` is the created or updated resource. For DELETE it is `{}`.
- Responses use `camelCase` keys, `ISO-8601` dates (`2026-11-26` for dates, `2026-11-26T14:30:00Z` for date-times), and `HH:mm` for times.

### 0.4 Standard CRUD pattern

Each resource `/x` follows the same pattern unless stated otherwise.

| Method | Path | Purpose | Response `data` |
| --- | --- | --- | --- |
| GET | `/x` | List (paginated) | `{ "items": [Resource], "pagination": {...} }` |
| GET | `/x/{id}` | Get one | `Resource` |
| POST | `/x` | Create | `Resource` (HTTP 201) |
| PUT | `/x/{id}` | Update (full or partial; send only the fields to change) | `Resource` |
| DELETE | `/x/{id}` | Delete | `{}` |

List query params: `page` (default 1), `limit` (default 20, max 100), `search` (optional text), plus the filters listed per endpoint.

Pagination object:

```json
{ "page": 1, "limit": 20, "total": 134, "totalPages": 7 }
```

> PUT and DELETE always use `/x/{id}`. `{id}` is a string (UUID or ObjectId, backend's choice).

### 0.5 Error format

```json
{
  "message": "Validation failed",
  "errors": [{ "field": "email", "message": "Email is invalid" }]
}
```

| HTTP | Meaning |
| --- | --- |
| 200 / 201 | OK / Created |
| 400 | Validation error or bad request |
| 401 | Missing, invalid or expired token |
| 403 | Authenticated, but no permission for this action |
| 404 | Resource not found |
| 409 | Conflict (duplicate email, phone, plate, and so on; or deleting a resource that is in use) |
| 500 | Server error |

### 0.6 Images and file uploads (Base64 in → URL out)

All creates and updates use **`Content-Type: application/json`**. Any image or document field is sent as a **Base64 object** inside that JSON. Any **GET** (list, detail, login, profile, and so on) returns a **public HTTPS URL** string the client loads over the network (browser `<img src>`, mobile image loader, PDF viewer, and so on).

#### Summary

| Direction | Format | Type in contract |
| --- | --- | --- |
| **POST / PUT** (upload, replace file) | Base64 inside JSON | `FileUpload` object |
| **GET** (read resource) | Network URL | `string` (URL) or `null` |
| **PUT** (keep existing file) | Omit the field, or send `null` | not applicable |

#### `FileUpload` object (request only)

Used on **POST** and **PUT** for every field listed below. Never returned in responses.

| Key | Type | Required | Description |
| --- | --- | --- | --- |
| `fileName` | string | yes | Original name, including extension (e.g. `license.jpg`) |
| `mimeType` | string | yes | IANA MIME type (e.g. `image/jpeg`, `image/png`, `application/pdf`) |
| `base64` | string | yes | Raw Base64 **without** the `data:image/jpeg;base64,` prefix |

Example (field name `licenseImage` on a vehicle):

```json
{
  "busNum": "12",
  "plateNum": "ABC123",
  "maxSeats": 30,
  "licenseExpiryDate": "2027-01-15",
  "vehicleTypeId": "vt1",
  "licenseImage": {
    "fileName": "license.jpg",
    "mimeType": "image/jpeg",
    "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  },
  "busImage": {
    "fileName": "bus-front.png",
    "mimeType": "image/png",
    "base64": "iVBORw0KGgoAAAANSUhEUg..."
  }
}
```

#### File URL string (response only)

On every **GET**, and on the `data` object after **POST** / **PUT**, each file field is a **full absolute URL** to the stored file:

```json
{
  "id": "v1",
  "busNum": "12",
  "licenseImage": "https://cdn.kidsero.com/storage/vehicles/v1/license.jpg",
  "busImage": "https://cdn.kidsero.com/storage/vehicles/v1/bus-front.png"
}
```

| Response value | Meaning |
| --- | --- |
| `"https://..."` | File exists; client fetches it with a normal HTTP GET (URLs are public, no auth needed) |
| `null` | Optional field and no file was uploaded |

The API **never** returns Base64 in responses.

#### Validation rules

| Rule | Value |
| --- | --- |
| Allowed image types | `image/jpeg`, `image/jpg`, `image/png` |
| Allowed document types (if needed later) | `application/pdf` |
| Max decoded file size | **5 MB** per field |
| Max Base64 string length | ~6.9 MB characters (≈ 5 MB binary) |

Invalid `mimeType`, corrupt Base64, or oversize payload → **400** with `errors[].field` set to the field name (e.g. `licenseImage`).

#### Create vs update behavior

| Action | Optional file field (e.g. `busImage`) | Required file field (e.g. `licenseImage` on create) |
| --- | --- | --- |
| **POST** create | Omit or send `FileUpload` | Must send `FileUpload` |
| **PUT** update | Omit or `null` = **keep** current file; send `FileUpload` = **replace** | Must send `FileUpload` if replacing; on create rules apply for first upload |
| **DELETE** resource | — | Stored files removed with the record |

#### All file fields in this API

Fields marked **yes** are required on **POST** create. On **PUT**, required fields follow the table above.

| Section | Endpoint / resource | Field | Required on create |
| --- | --- | --- | --- |
| Super Admin | Organization | `logo` | no |
| Organization | Vehicle | `licenseImage` | yes |
| Organization | Vehicle | `busImage` | no |
| Organization | Driver | `licenseImage` | yes |
| Organization | Driver | `driverImage` | no |
| Organization | Driver | `nationalIdImage` | no |
| Organization | Coordinator | `driverImage` | no |
| Organization | Coordinator | `nationalIdImage` | no |
| Organization | Student | `studentImage` | no |
| Driver app | Profile (`image`) | `image` | no |

Coordinators use the same `driverImage` key name as drivers (profile photo), not a separate `coordinatorImage` key.

#### Client implementation notes

- **Web:** read `File` / `<input type="file">` → `ArrayBuffer` → Base64 → build `FileUpload` → JSON `POST`/`PUT`.
- **Mobile:** read image from camera or gallery → encode Base64 → same JSON body.
- **Display:** use the URL from GET responses directly; do not cache Base64 from old requests after a successful upload.

### 0.7 Enums

| Enum | Values |
| --- | --- |
| `status` (organization, vehicle type) | `active`, `inActive` |
| `rideType` | `morning`, `afternoon` |
| `frequency` | `once`, `repeat` |
| `repeatType` | `limited`, `unlimited` |
| `tripStatus` | `notStarted`, `inProgress`, `finished`, `canceled` (see note in the trips section) |
| `paidStatus` (invoice) | `paid`, `unpaid` |
| `zoneType` | `circle`, `polygon` |

### 0.8 Permissions model

The login response contains `permissions`: an array of `{ "name": string, "actions": string[] }`.

For a **super admin**, `permissions` is an empty array and all actions are allowed.

Actions are strings such as `view`, `create`, `update`, `delete`. The `/role/permissions` endpoint returns the full list of what can be assigned.

```json
"permissions": [
  { "name": "vehicles", "actions": ["view", "create"] }
]
```

### 0.9 Arabic / English names (`xxxAr` keys)

Every **display name** that users see in the apps comes in two languages: the main key (English) and the same key with an `Ar` suffix (Arabic).

| English key | Arabic key |
| --- | --- |
| `name` | `nameAr` |
| `address` | `addressAr` |
| `cityName` | `cityNameAr` |
| `routeName` | `routeNameAr` |
| `features` (array) | `featuresAr` (array) |

Rules:

- **Request:** the English key and the Arabic key are both sent in the same body. The Arabic key is **required** when the Super Admin enters the data (country, city, organization, organization type, vehicle type, plan, super-admin role, zone). It is **optional** when an organization enters the data (pickup point, route, trip, organization role).
- **Response:** both keys are **always** returned. An optional Arabic value that was not entered is `null`. Clients show the Arabic key when the app language is Arabic and fall back to the English key if the Arabic value is `null`.
- **Joined names** follow the same pattern. Every `xxxName` returned alongside an id (for example `countryName`, `orgTypeName`, `roleName`, `zoneName`, `vehicleTypeName`, `orgName`) also has an `xxxNameAr` key. They are read-only.
- **Not translated:** names of people (users, admins, drivers, coordinators, students), emails, phones, plate numbers, bus numbers, codes, and file names.
- Filters and `search` match both the English and the Arabic value.

---

# PART 1: SUPER ADMIN (`/api/superadmin`)

## 1.1 Auth

### POST `/login`

Request:

```json
{ "email": "admin@example.com", "password": "123456" }
```

Response 200:

```json
{
  "message": "success",
  "data": {
    "user": {
      "email": "admin@example.com",
      "username": "Admin",
      "permissions": [],
      "rolename": "Super Admin",
      "rolenameAr": "مدير النظام"
    },
    "token": "eyJhbGciOi..."
  }
}
```

The same shape is used by the organization login. Errors: 400 (validation), 401 (wrong credentials).

## 1.2 Dashboard

### GET `/dashboard`

Query: `startDate` (date), `endDate` (date).

```json
{
  "message": "success",
  "data": {
    "summary": {
      "organizationNum": 5,
      "vehicleNum": 10,
      "driverNum": 100,
      "userNum": 0,
      "cities": [
        { "cityId": "c1", "cityName": "Cairo", "cityNameAr": "القاهرة", "organizationNum": 5 }
      ]
    }
  }
}
```

## 1.3 Country: `/country`

Resource:

```json
{ "id": "ctr1", "name": "Egypt", "nameAr": "مصر" }
```

| Method | Path | Request body | Response `data` |
| --- | --- | --- | --- |
| GET | `/country` | none | `{ items: [Country], pagination }` |
| GET | `/country/{id}` | none | `Country` |
| POST | `/country` | `{ "name": "Egypt", "nameAr": "مصر" }` | `Country` |
| PUT | `/country/{id}` | `{ "name": "Egypt", "nameAr": "مصر" }` | `Country` |
| DELETE | `/country/{id}` | none | `{}` |

## 1.4 City: `/city`

Request body (POST, PUT): `{ "name": "Cairo", "nameAr": "القاهرة", "countryId": "ctr1" }`

Resource: `{ "id": "c1", "name": "Cairo", "nameAr": "القاهرة", "countryName": "Egypt", "countryNameAr": "مصر" }`

The response also includes `countryId`, so edit forms can pre-select the country.

Methods: GET (list, filter `countryId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 1.5 Organization type: `/organization/type`

Request: `{ "name": "School", "nameAr": "مدرسة" }`. Resource: `{ "id": "t1", "name": "School", "nameAr": "مدرسة" }`.

Methods: GET, GET `/organization/type/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 1.6 Organization: `/organization`

Request body (POST, PUT; JSON, see **0.6** for `logo`):

| Key | Type (request) | Type (response) | Required | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | string | yes | English name |
| `nameAr` | string | string | yes | Arabic name |
| `email` | string | string | yes | Unique. Org admin login. |
| `phone` | string | string | yes | |
| `address` | string | string | yes | English address |
| `addressAr` | string | string | yes | Arabic address |
| `password` | string | — | yes on create | Min 6. Write-only; never returned. |
| `logo` | `FileUpload` | URL string or `null` | no | Base64 on write; HTTPS URL on read |
| `cityId` | string | string | yes | |
| `countryId` | string | string | yes | |
| `orgTypeId` | string | string | yes | |
| `orgCollectCash` | boolean | boolean | yes | `true`: the org collects cash itself |
| `status` | enum | enum | yes | `active` / `inActive` |
| `cuttingDate` | date or null | same | no | See `/settings` |
| `dueDuration` | integer or null | same | no | See `/settings` |
| `collectDate` | date or null | same | no | See `/settings` |

Response (resource): the same keys (**without** `password`) plus `id`. It also returns `cityName`, `cityNameAr`, `countryName`, `countryNameAr`, `orgTypeName` and `orgTypeNameAr`.

```json
{
  "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل", "email": "info@future.com",
  "phone": "+201000000000", "address": "...", "addressAr": "...", "logo": "https://.../logo.png",
  "cityId": "c1", "cityName": "Cairo", "cityNameAr": "القاهرة",
  "countryId": "ctr1", "countryName": "Egypt", "countryNameAr": "مصر",
  "orgTypeId": "t1", "orgTypeName": "School", "orgTypeNameAr": "مدرسة",
  "orgCollectCash": true, "status": "active",
  "cuttingDate": null, "dueDuration": null, "collectDate": null
}
```

Methods: GET (filters `status`, `cityId`, `orgTypeId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

If `cuttingDate`, `dueDuration` or `collectDate` are `null`, the global values from `/settings` apply.

## 1.7 Vehicle type: `/vehicle/type`

Request: `{ "name": "Mini bus", "nameAr": "ميني باص", "capacity": 20, "status": "active" }`

Resource: same keys plus `id`.

Methods: GET (filter `status`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 1.8 Plan: `/plan`

Request:

```json
{
  "name": "Basic",
  "nameAr": "الأساسية",
  "pricePerStudent": 10.5,
  "pricePerVehicle": 100,
  "features": ["Live tracking", "Parent notifications"],
  "featuresAr": ["التتبع المباشر", "إشعارات أولياء الأمور"],
  "freeStudentLimit": 20,
  "freeVehicleLimit": 1
}
```

Resource: same keys plus `id`.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 1.9 Settings: `/settings`

Global defaults for invoicing.

Body (and resource):

```json
{ "cuttingDate": "2026-12-25", "dueDuration": 10, "collectDate": "2026-12-28" }
```

| Key | Meaning |
| --- | --- |
| `cuttingDate` | Date (`YYYY-MM-DD`) the billing cycle is cut and the invoice generated |
| `dueDuration` | Number of days after the invoice date until payment is due |
| `collectDate` | Date (`YYYY-MM-DD`) the money is collected |

Settings is a single record, so the methods are:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/settings` | Get the current settings |
| POST | `/settings` | Create the settings (only if none exist; otherwise 409) |
| PUT | `/settings` | Update the settings |
| DELETE | `/settings` | Reset to defaults |

There is no `{id}`, because the record is a singleton.

## 1.10 Invoices

| Method | Path | Query | Purpose |
| --- | --- | --- | --- |
| GET | `/organization/invoice/{orgId}` | `startDate`, `endDate` | Get the existing invoice(s) of an org in that range |
| POST | `/organization/generate-invoice/{orgId}` | `startDate`, `endDate` | Generate a new invoice for the range |

> `generate-invoice` is a POST because it creates data.

Invoice object (single invoice):

```json
{
  "message": "success",
  "data": {
    "invoiceNum": "INV-2026-0001",
    "orgName": "Future School",
    "orgNameAr": "مدرسة المستقبل",
    "startDate": "2026-10-01",
    "endDate": "2026-10-31",
    "paidStatus": "unpaid",
    "summary": { "totalStudents": 120, "totalVehicles": 6 },
    "cash": 1800.0,
    "remainingCash": 1800.0
  }
}
```

`cash` is the total invoice amount. `remainingCash` is what is still unpaid.

GET returns `data` as an **array** of invoices if several fall in the range. POST returns the single created invoice.

## 1.11 Role permissions: `/role/permissions`

### GET `/role/permissions`

Returns all assignable permissions. `name` is the permission key (used in role requests); `nameAr` is its Arabic display label.

```json
{
  "message": "success",
  "data": [
    { "name": "organizations", "nameAr": "المؤسسات", "actions": ["view", "create", "update", "delete"] },
    { "name": "vehicles", "nameAr": "المركبات", "actions": ["view", "create", "update", "delete"] }
  ]
}
```

## 1.12 Role: `/role`

Request:

```json
{
  "name": "Support",
  "nameAr": "الدعم",
  "permissions": [
    { "name": "organizations", "actions": ["view"] }
  ]
}
```

> The notes spell the key `permissons`. The contract fixes it to **`permissions`**.

Resource:

```json
{ "id": "r1", "name": "Support", "nameAr": "الدعم", "permissions": [{ "name": "organizations", "actions": ["view"] }] }
```

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`. Deleting a role that is assigned to admins returns 409.

## 1.13 Admin: `/admin`

Request: `{ "name": "Ali", "email": "ali@x.com", "password": "123456", "roleId": "r1" }`

On PUT, `password` is optional.

Resource: `{ "id": "a1", "name": "Ali", "email": "ali@x.com", "roleId": "r1", "roleName": "Support", "roleNameAr": "الدعم" }`

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 1.14 Zones: `/zones`

A zone is defined **one of two ways**, selected by `zoneType`:

- `circle`: a center point and a radius.
- `polygon`: a list of points forming a polygon.

Request:

```json
// circle
{
  "name": "Nasr City A",
  "nameAr": "مدينة نصر أ",
  "cityId": "c1",
  "zoneType": "circle",
  "centerOfCoverageArea": { "lat": 30.0561, "lng": 31.3301 },
  "coverageAreaRadius": 2500,
  "points": null
}

// polygon
{
  "name": "Maadi B",
  "nameAr": "المعادي ب",
  "cityId": "c1",
  "zoneType": "polygon",
  "points": [
    { "lat": 29.96, "lng": 31.25 },
    { "lat": 29.97, "lng": 31.27 },
    { "lat": 29.95, "lng": 31.28 }
  ],
  "centerOfCoverageArea": null,
  "coverageAreaRadius": null
}
```

Rules:

- `zoneType: circle` requires `centerOfCoverageArea` and `coverageAreaRadius` (in **meters**). `points` must be `null`.
- `zoneType: polygon` requires `points` (min 3). The circle fields must be `null`.
- `zoneType` tells the backend and frontend which mode is used.

Resource: the same keys plus `id`, `cityName` and `cityNameAr`.

Methods: GET (filter `cityId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

---

# PART 2: ORGANIZATION ADMIN (`/api/organization`)

Every data endpoint in this part is automatically scoped to the logged-in organization. No `orgId` is sent.

## 2.1 Auth

### POST `/login`

Request: `{ "email": "...", "password": "..." }`. Response: identical to the Super Admin login (`user` + `token`).

## 2.2 Dashboard

### GET `/dashboard`

Query: `startDate`, `endDate`, and optional `tripStatus` (`notStarted`, `inProgress`, `finished`, `canceled`).

```json
{
  "message": "success",
  "data": {
    "vehiclesNum": 10,
    "driversNum": 12,
    "coordinatorsNum": 10,
    "studentsNum": 300,
    "activeRides": 3,
    "completedRides": 120,
    "routes": 8,
    "canceledRides": 4,
    "morningRides": 70,
    "afternoonRides": 54
  }
}
```

> The notes had typos (`vehicelsNum`). The contract uses `vehiclesNum`.

For the trip-status graphs, the dashboard also returns:

```json
"tripsByStatus": { "notStarted": 20, "inProgress": 3, "finished": 120, "canceled": 4 }
```

## 2.3 Admins, roles, permissions

These work **exactly like Super Admin sections 1.11, 1.12 and 1.13**, with the same keys and shapes. They are scoped to the organization.

- `GET /role/permissions`: permissions available to org roles. This is a different list from the Super Admin's.
- `/role`: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`
- `/admin`: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`

## 2.4 Vehicle types

### GET `/vehicles/types`

Read-only. Returns only types with `status = active`.

```json
{ "message": "success", "data": [{ "id": "vt1", "name": "Mini bus", "nameAr": "ميني باص" }] }
```

## 2.5 Vehicles: `/vehicles`

Request (JSON; images per **0.6**):

| Key | Type (request) | Type (response) | Required |
| --- | --- | --- | --- |
| `busNum` | string | string | yes |
| `plateNum` | string | string | yes |
| `maxSeats` | integer | integer | yes |
| `licenseImage` | `FileUpload` | URL string | yes on create |
| `licenseExpiryDate` | date | date | yes |
| `vehicleTypeId` | string | string | yes |
| `busImage` | `FileUpload` | URL string or `null` | no |

Response: the same keys plus `id`. Image fields are **URLs**, not Base64. It also returns `vehicleTypeName` and `vehicleTypeNameAr`.

Methods: GET (filters `vehicleTypeId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 2.6 Drivers: `/drivers`

Request (JSON; images per **0.6**):

| Key | Type (request) | Type (response) | Required |
| --- | --- | --- | --- |
| `name` | string | string | yes |
| `phone` | string | string | yes (unique, used for mobile login) |
| `password` | string | — | yes on create |
| `nationalId` | string | string | yes |
| `licenseExpiryDate` | date | date | yes |
| `licenseImage` | `FileUpload` | URL string | yes on create |
| `driverImage` | `FileUpload` | URL string or `null` | no |
| `nationalIdImage` | `FileUpload` | URL string or `null` | no |

Response: the same keys (**without** `password`) plus `id`. Image fields are **URLs**.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 2.7 Coordinators: `/coordinators`

Same as drivers **without** `licenseExpiryDate` and `licenseImage` (JSON + **0.6**):

| Key | Type (request) | Type (response) | Required |
| --- | --- | --- | --- |
| `name`, `phone`, `nationalId` | string | string | yes |
| `password` | string | — | yes on create |
| `driverImage` | `FileUpload` | URL string or `null` | no |
| `nationalIdImage` | `FileUpload` | URL string or `null` | no |

Response: the same keys (**without** `password`) plus `id`.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

> The mobile app does not tell drivers and coordinators apart. Both log in on `/api/drivers`, and both are assigned to trips. See the notes in Part 3.

## 2.8 Students: `/students`

Request (JSON; images per **0.6**):

| Key | Type (request) | Type (response) | Required |
| --- | --- | --- | --- |
| `name` | string | string | yes |
| `grade` | string | string | yes |
| `classroom` | string | string | yes |
| `zoneId` | string | string | yes |
| `parentNum` | string | string | yes (parent phone) |
| `studentImage` | `FileUpload` | URL string or `null` | no |

Response: the same keys plus `id` and `studentCode`. It also returns `zoneName` and `zoneNameAr`.

`studentCode` is **generated by the server** on create. It is unique, read-only, and never sent in requests.

Methods: GET (filters `grade`, `classroom`, `zoneId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 2.9 Zones: `/zones`

Methods: **GET** (list), **GET `/{id}`**, **PUT `/{id}`** only. The org cannot create or delete zones.

The request and response shapes are the same as Super Admin 1.14. The org can edit the zones of its own city. Zones are visible to all orgs in their city.

## 2.10 Invoice: `/invoice`

### GET `/invoice`

Query: `startDate`, `endDate`. Response: the same invoice object as Super Admin 1.10, but only for the logged-in organization (no `orgId`). `data` is an array of invoices.

## 2.11 Profile: `/profile`

### GET `/profile`

Returns the organization's details, in the same shape as the Super Admin organization resource (1.6, without `password`).

## 2.12 Pickup points: `/pickup-points`

Request:

```json
{
  "pickupPointName": "Gate 3",
  "pickupPointNameAr": "البوابة 3",
  "address": "12 Street, Nasr City",
  "addressAr": "12 شارع، مدينة نصر",
  "lat": 30.0561,
  "lng": 31.3301,
  "zoneId": "z1"
}
```

Response: the same keys plus `id`, `zoneName` and `zoneNameAr`.

Methods: GET (filter `zoneId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 2.13 Routes: `/route`

Request:

```json
{
  "routeName": "Route 1",
  "routeNameAr": "الخط 1",
  "pickupPoints": [
    { "pickupPointId": "p1", "order": 1 },
    { "pickupPointId": "p2", "order": 2 }
  ]
}
```

**[PENDING]** Each pickup point carries an `order` (the stop sequence, starting at 1). Not yet confirmed; see Pending at the end.

Response:

```json
{
  "id": "rt1",
  "routeName": "Route 1",
  "routeNameAr": "الخط 1",
  "pickupPoints": [
    { "pickupPointId": "p1", "pickupPointName": "Gate 3", "pickupPointNameAr": "البوابة 3", "lat": 30.05, "lng": 31.33, "order": 1 }
  ]
}
```

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

## 2.14 Trips: `/trips`

Request:

```json
{
  "rideName": "Morning Route 1",
  "rideNameAr": "رحلة الصباح 1",
  "rideType": "morning",
  "frequency": "repeat",
  "repeatType": "limited",
  "startDate": "2026-12-01",
  "endDate": "2026-12-31",
  "startTime": "07:00",
  "driverId": "d1",
  "routeId": "rt1",
  "vehicleId": "v1",
  "coordinatorId": "co1",
  "students": [{ "studentId": "s1" }, { "studentId": "s2" }]
}
```

Conditional rules:

| Condition | Required |
| --- | --- |
| `frequency = once` | `startDate` only (the trip date). `repeatType` and `endDate` are not sent. |
| `frequency = repeat` | `repeatType` is required |
| `repeatType = limited` | `startDate` and `endDate` |
| `repeatType = unlimited` | `startDate` only |

> `startTime` (`HH:mm`) is the scheduled start time, used by the mobile app and parent notifications.

Response:

```json
{
  "id": "t1",
  "rideName": "Morning Route 1",
  "rideNameAr": "رحلة الصباح 1",
  "rideType": "morning",
  "frequency": "repeat",
  "repeatType": "limited",
  "startDate": "2026-12-01",
  "endDate": "2026-12-31",
  "startTime": "07:00",
  "status": "notStarted",
  "driver": { "id": "d1", "name": "Omar" },
  "coordinator": { "id": "co1", "name": "Sara" },
  "vehicle": { "id": "v1", "busNum": "12", "plateNum": "ABC123" },
  "route": { "id": "rt1", "routeName": "Route 1", "routeNameAr": "الخط 1" },
  "students": [{ "id": "s1", "name": "Ahmed", "studentCode": "STU-0001" }]
}
```

`status` is set by the server and starts as `notStarted`. It moves to `inProgress` when the driver starts the trip, and to `finished` when the driver ends it. It cannot be sent in a request.

`canceled` is set when the org deletes or cancels an upcoming trip. The dashboard shows `canceledRides`. DELETE on an `inProgress` trip returns 409.

Methods: GET (filters `status`, `rideType`, `driverId`, `vehicleId`, `startDate`, `endDate`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

---

# PART 3: DRIVER / COORDINATOR MOBILE APP (`/api/drivers`)

> The driver and the coordinator of the bus are **the same entity** in the app. Both log in with their phone and password. Both see the trips assigned to them, either as `driverId` or as `coordinatorId`, in the same way.

## 3.1 Login

### POST `/login`

```json
{ "phone": "+201000000000", "password": "123456" }
```

Response:

```json
{
  "message": "success",
  "data": {
    "user": {
      "id": "d1",
      "name": "Omar",
      "phone": "+201000000000",
      "image": "https://.../d1.png",
      "role": "driver"
    },
    "token": "eyJhbGciOi..."
  }
}
```

`role` is `driver` or `coordinator`. It is informational only.

## 3.2 Profile

### GET `/profile`

Returns `{ id, name, phone, nationalId, image, role, organizationName }`. `image` is an HTTPS **URL** (or `null`), never Base64. See **0.6**.

### PUT `/profile` (JSON)

Editable fields:

| Key | Type (request) | Type (response) |
| --- | --- | --- |
| `name` | string | string |
| `phone` | string | string |
| `password` | string (optional) | never returned |
| `image` | `FileUpload` (optional) | URL string or `null` |

Omit `image` or send `null` to keep the current photo; send `FileUpload` to replace it (**0.6**). All other fields are read-only. Response: the updated profile with `image` as a URL.

## 3.3 Logout

### POST `/logout`

No body. Invalidates the token. Response: `{ "message": "success", "data": {} }`.

## 3.4 Trips

### GET `/trips`

Returns only trips assigned to the logged-in user. Query: `startDate`, `endDate`.

```json
{
  "message": "success",
  "data": [
    {
      "id": "t1",
      "rideName": "Morning Route 1",
      "rideNameAr": "رحلة الصباح 1",
      "rideType": "morning",
      "date": "2026-12-01",
      "startTime": "07:00",
      "status": "notStarted",
      "routeName": "Route 1",
      "routeNameAr": "الخط 1",
      "vehicle": { "busNum": "12", "plateNum": "ABC123" },
      "studentsCount": 25
    }
  ]
}
```

### GET `/trips/{id}`

Full trip details, including the students and their parents' phone numbers.

```json
{
  "message": "success",
  "data": {
    "id": "t1",
    "rideName": "Morning Route 1",
    "rideNameAr": "رحلة الصباح 1",
    "rideType": "morning",
    "date": "2026-12-01",
    "startTime": "07:00",
    "status": "notStarted",
    "driver": { "id": "d1", "name": "Omar", "phone": "+2010..." },
    "coordinator": { "id": "co1", "name": "Sara", "phone": "+2011..." },
    "vehicle": { "id": "v1", "busNum": "12", "plateNum": "ABC123", "maxSeats": 30 },
    "route": {
      "id": "rt1",
      "routeName": "Route 1",
      "routeNameAr": "الخط 1",
      "pickupPoints": [
        { "id": "p1", "pickupPointName": "Gate 3", "pickupPointNameAr": "البوابة 3", "address": "...", "addressAr": "...", "lat": 30.05, "lng": 31.33, "order": 1 }
      ]
    },
    "students": [
      {
        "id": "s1",
        "name": "Ahmed",
        "studentCode": "STU-0001",
        "grade": "3",
        "classroom": "A",
        "image": "https://.../s1.png",
        "parentNum": "+2012...",
        "pickupPointId": "p1"
      }
    ]
  }
}
```

A trip that is not assigned to the user returns 403 or 404.

### POST `/trip/start`

```json
{ "tripId": "t1" }
```

Sets `status` to `inProgress`. Either the driver or the coordinator of the trip can start it. Response: `{ "id": "t1", "status": "inProgress", "startedAt": "2026-12-01T05:01:00Z" }`.

Errors: 409 if the trip is not `notStarted` or the user already has another `inProgress` trip.

### POST `/trip/end`

```json
{ "tripId": "t1" }
```

Sets `status` to `finished`. Either the driver or the coordinator of the trip can end it. Response: `{ "id": "t1", "status": "finished", "endedAt": "2026-12-01T06:10:00Z" }`.

Errors: 409 if the trip is not `inProgress`.

> The path is singular (`/trip/start`, `/trip/end`, `/trip/history`), while the list is plural (`/trips`). Backend and mobile must follow the same spelling.

### GET `/trip/history`

Query: `startDate`, `endDate`, `page`, `limit`. Returns the user's `finished` and `canceled` trips, newest first.

```json
{
  "message": "success",
  "data": {
    "items": [
      {
        "id": "t1", "rideName": "Morning Route 1", "rideNameAr": "رحلة الصباح 1", "rideType": "morning",
        "date": "2026-11-25", "status": "finished",
        "startedAt": "2026-11-25T05:01:00Z", "endedAt": "2026-11-25T06:10:00Z",
        "studentsCount": 25
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 40, "totalPages": 2 }
  }
}
```

---

# Final Decisions and Pending Items

## Confirmed in the meeting

- **Paths**: PUT and DELETE use `/x/{id}` everywhere. `{id}` is a string.
- **Settings** is a single record with no `{id}`. DELETE resets it to defaults.
- **Zones** use an explicit `zoneType` field (`circle` or `polygon`).
- **Trip statuses**: `notStarted`, `inProgress`, `finished`, `canceled`.
- **Trip `startTime`** (`HH:mm`) is included.
- **Invoice `paidStatus`**: `paid` or `unpaid` only. `generate-invoice` is a **POST**.
- **Permission actions**: `view`, `create`, `update`, `delete`.
- **Org `/role/permissions`** is a separate, smaller list for organization features only.
- **Mobile app**: drivers and coordinators both log in on `/api/drivers` with phone and password. A trip has both a driver and a coordinator. Both see the trip and either can start or end it.
- **Mobile profile PUT** editable fields: `name`, `phone`, `password`, `image`.
- **Dates**: `cuttingDate` and `collectDate` are full dates (`YYYY-MM-DD`). `dueDuration` is a number of days.
- **Files**: Base64 `FileUpload` in JSON on POST and PUT. Public HTTPS URLs on all responses.
- **Language**: API messages (`message`, `errors`) are English only and there is no `Accept-Language` header. Data names are bilingual through the `Ar` keys.
- **Arabic names**: every display name has an `Ar` twin key (`name` / `nameAr`, and so on). See 0.9.
- **Lists** use the filters and pagination defined in 0.4.
- **Typos fixed from the notes**: `permissons` to `permissions`, `vehicelsNum` to `vehiclesNum`.

## Pending

- **Route pickup point `order`** (stop sequence): not decided yet. The contract currently includes `order`. Confirm it, or remove it and use array position as the order.
