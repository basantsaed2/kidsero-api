# KIDSERO API CONTRACT (v1.2)

*Version 1.7 is added at the end of this document. Aboneh is a private bus subscription, separate from a school. A student may be in one school and on Aboneh at the same time.*

*Version 1.6 is added at the end of this document. Spreadsheet import, the parent alternative phone, the daily purchase limit, the invoice note, and the organization logo on the home screens are specified there.*

*Version 1.5 is added at the end of this document. Wallet top-up no longer uses paymentReference. A manual top-up waits for approval. A gateway top-up is credited only after the Paymob callback.*

*Version 1.4 is added at the end of this document. Creating an organization now requires a school plan. Parent plan payment no longer uses paymentReference. It uses a manual receipt or a gateway integration.*

*Version 1.3 is added at the end of this document. Three rules in the earlier pages are replaced: a student who already belongs to a school moves only after the parent accepts, a morning stop cannot be left before the boarding list is sent, and an afternoon trip starts with the list of students the driver is taking home.*

This contract is final. All decisions taken in the meeting are listed at the end.

### 0. Global Conventions

#### 0.1 Base URLs

| **App** | **Base path** |
|---|---|
| Super Admin panel | `/api/superadmin` |
| Organization (Org Admin) panel | `/api/organization` |
| Driver/Coordinator mobile app | `/api/drivers` |
| Parent mobile app | `/api/parents` |

All endpoint paths below are relative to the base path of their section.

#### 0.2 Headers

| **Header** | **Value** | **When** |
|---|---|---|
| `Content-Type` | `application/json` | **All** requests, including creates/updates that contain images or files (see 0.6) |
| `Authorization` | `Bearer <token>` | All endpoints except `/login` |

*Images and documents are **never** sent as `multipart/form-data`. They are embedded in the JSON body as **Base64** (section 0.6).*

#### 0.3 Response envelope

Every response uses this shape.

```json
{
  "message": "success",
  "data": {}
}
```

- `data` is an **object** for single resources, and an **array** for lists (see 0.4 for the paginated form).
- For POST, PUT and DELETE, `data` is the created or updated resource. For DELETE it is `{}`.
- Responses use `camelCase` keys, `ISO-8601` dates (`2026-11-26` for dates, `2026-11-26T14:30:00Z` for date-times), and `HH:mm` for times.

#### 0.4 Standard CRUD pattern

Each resource `/x` follows the same pattern unless stated otherwise.

| **Method** | **Path** | **Purpose** | **Response `data`** |
|---|---|---|---|
| GET | `/x` | List (paginated) | `{ "items": [Resource], "pagination": {...} }` |
| GET | `/x/{id}` | Get one | `Resource` |
| POST | `/x` | Create | `Resource` (HTTP 201) |
| PUT | `/x/{id}` | Update (full or partial; send only the fields to change) | `Resource` |
| DELETE | `/x/{id}` | Delete | `{}` |

List query params: `page` (default 1), `limit` (default 20, max 100), `search` (optional text), plus the filters listed per endpoint.

Pagination object:

`{ "page": 1, "limit": 20, "total": 134, "totalPages": 7 }`

*PUT and DELETE always use `/x/{id}`. `{id}` is a string (UUID or ObjectId, backend's choice).*

#### 0.5 Error format

```json
{
  "message": "Validation failed",
  "errors": [{ "field": "email", "message": "Email is invalid" }]
}
```

| **HTTP** | **Meaning** |
|---|---|
| 200 / 201 | OK / Created |
| 400 | Validation error or bad request |
| 401 | Missing, invalid or expired token |
| 403 | Authenticated, but no permission for this action |
| 404 | Resource not found |
| 409 | Conflict (duplicate email, phone, plate, and so on; or deleting a resource that is in use) |
| 500 | Server error |

#### 0.6 Images and file uploads (Base64 in → URL out)

All creates and updates use **`Content-Type: application/json`**. Any image or document field is sent as a **Base64 object** inside that JSON. Any **GET** (list, detail, login, profile, and so on) returns a **public HTTPS URL** string the client loads over the network (browser `<img src>`, mobile image loader, PDF viewer, and so on).

##### Summary

| **Direction** | **Format** | **Type in contract** |
|---|---|---|
| **POST / PUT** (upload, replace file) | Base64 inside JSON | `FileUpload` object |
| **GET** (read resource) | Network URL | `string` (URL) or `null` |
| **PUT** (keep existing file) | Omit the field, or send `null` | not applicable |

##### `FileUpload` object (request only)

Used on **POST** and **PUT** for every field listed below. Never returned in responses.

| **Key** | **Type** | **Required** | **Description** |
|---|---|---|---|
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

##### File URL string (response only)

On every **GET**, and on the `data` object after **POST** / **PUT**, each file field is a **full absolute URL** to the stored file:

```json
{
  "id": "v1",
  "busNum": "12",
  "licenseImage": "https://cdn.kidsero.com/storage/vehicles/v1/license.jpg",
  "busImage": "https://cdn.kidsero.com/storage/vehicles/v1/bus-front.png"
}
```

| **Response value** | **Meaning** |
|---|---|
| `"https://..."` | File exists; client fetches it with a normal HTTP GET (URLs are public, no auth needed) |
| `null` | Optional field and no file was uploaded |

The API **never** returns Base64 in responses.

##### Validation rules

| **Rule** | **Value** |
|---|---|
| Allowed image types | `image/jpeg`, `image/jpg`, `image/png` |
| Allowed document types (if needed later) | `application/pdf` |
| Max decoded file size | **5 MB** per field |
| Max Base64 string length | ~6.9 MB characters (≈ 5 MB binary) |

Invalid `mimeType`, corrupt Base64, or oversize payload → **400** with `errors[].field` set to the field name (e.g. `licenseImage`).

##### Create vs update behavior

| **Action** | **Optional file field (e.g. `busImage`)** | **Required file field (e.g. `licenseImage` on create)** |
|---|---|---|
| **POST** create | Omit or send `FileUpload` | Must send `FileUpload` |
| **PUT** update | Omit or `null` = **keep** current file; send `FileUpload` = **replace** | Must send `FileUpload` if replacing; on create rules apply for first upload |
| **DELETE** resource | — | Stored files removed with the record |

##### All file fields in this API

Fields marked **(req)** are required on **POST** create. On **PUT**, required fields follow the table above.

| **Section** | **Endpoint / resource** | **Field** | **Required on create** |
|---|---|---|---|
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

##### Client implementation notes

- **Web:** read `File` / `<input type="file">` → `ArrayBuffer` → Base64 → build `FileUpload` → JSON `POST`/`PUT`.
- **Mobile:** read image from camera or gallery → encode Base64 → same JSON body.
- **Display:** use the URL from GET responses directly; do not cache Base64 from old requests after a successful upload.

#### 0.7 Enums

| **Enum** | **Values** |
|---|---|
| `status` (organization, vehicle type) | `active`, `inActive` |
| `rideType` | `morning`, `afternoon` |
| `frequency` | `once`, `repeat` |
| `repeatType` | `limited`, `unlimited` |
| `tripStatus` | `notStarted`, `inProgress`, `finished`, `canceled` (see the trips section) |
| `pickupPointStatus` | `pending`, `approaching`, `arrived`, `completed` (see 2.15 and 3.5) |
| `alertType` (organization and driver) | `approaching` (one stop away), `arrived` (bus is at the pickup point) |
| `alertType` (parent) | `driverComing`, `arrived`, `stopUpdated` (see 4.7) |
| `paidStatus` (invoice) | `paid`, `unpaid` |
| `zoneType` | `circle`, `polygon` |

#### 0.8 Permissions model

The login response contains `permissions`: an array of `{ "name": string, "actions": string[] }`.

- For a **super admin**, `permissions` is an empty array and all actions are allowed.
- Actions are strings such as `view`, `create`, `update`, `delete`. The `/role/permissions` endpoint returns the full list of what can be assigned.

```json
"permissions": [
  { "name": "vehicles", "actions": ["view", "create"] }
]
```

#### 0.9 Arabic / English names (`xxxAr` keys)

Every **display name** that users see in the apps comes in two languages: the main key (English) and the same key with an `Ar` suffix (Arabic).

| **English key** | **Arabic key** |
|---|---|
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

## PART 1: SUPER ADMIN (`/api/superadmin`)

### 1.1 Auth

#### POST `/login`

Request:

`{ "email": "admin@example.com", "password": "123456" }`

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

### 1.2 Dashboard

#### GET `/dashboard`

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
        { "cityId": "c1", "cityName": "Cairo", "cityNameAr": "القاهرة", "cityNameAr": "القاهرة", "organizationNum": 5 }
      ]
    }
  }
}
```

### 1.3 Country: `/country`

Resource:

`{ "id": "ctr1", "name": "Egypt", "nameAr": "مصر" }`

| **Method** | **Path** | **Request body** | **Response `data`** |
|---|---|---|---|
| GET | `/country` | none | `{ items: [Country], pagination }` |
| GET | `/country/{id}` | none | `Country` |
| POST | `/country` | `{ "name": "Egypt", "nameAr": "مصر" }` | `Country` |
| PUT | `/country/{id}` | `{ "name": "Egypt", "nameAr": "مصر" }` | `Country` |
| DELETE | `/country/{id}` | none | `{}` |

### 1.4 City: `/city`

Request body (POST, PUT): `{ "name": "Cairo", "nameAr": "القاهرة", "countryId": "ctr1" }`

Resource: `{ "id": "c1", "name": "Cairo", "nameAr": "القاهرة", "countryName": "Egypt", "countryNameAr": "مصر" }`

The response also includes `countryId`, so edit forms can pre-select the country.

Methods: GET (list, filter `countryId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 1.5 Organization type: `/organization/type`

Request: `{ "name": "School", "nameAr": "مدرسة" }`. Resource: `{ "id": "t1", "name": "School", "nameAr": "مدرسة" }`.

Methods: GET, GET `/organization/type/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 1.6 Organization: `/organization`

Request body (POST, PUT; JSON — see **0.6** for `logo`):

| **Key** | **Type (request)** | **Type (response)** | **Required** | **Notes** |  |
|---|---|---|---|---|---|
| `name` | string | string | yes | English name |  |
| `nameAr` | string | string | yes | Arabic name |  |
| `email` | string | string | yes | Unique. Org admin login. |  |
| `phone` | string | string | yes |  |  |
| `address` | string | string | yes | English address |  |
| `addressAr` | string | string | yes | Arabic address |  |
| `password` | string | — | yes on create | Min 6. Write-only; never returned. |  |
| `logo` | `FileUpload` | URL string \ | `null` | no | Base64 on write; HTTPS URL on read |
| `cityId` | string | string | yes |  |  |
| `countryId` | string | string | yes |  |  |
| `orgTypeId` | string | string | yes |  |  |
| `orgCollectCash` | boolean | boolean | yes | `true`: the org collects cash itself |  |
| `status` | enum | enum | yes | `active` / `inActive` |  |
| `cuttingDate` | date or null | same | no | See `/settings` |  |
| `dueDuration` | integer or null | same | no | See `/settings` |  |
| `collectDate` | date or null | same | no | See `/settings` |  |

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

### 1.7 Vehicle type: `/vehicle/type`

Request: `{ "name": "Mini bus", "nameAr": "ميني باص", "capacity": 20, "status": "active" }`

Resource: same keys plus `id`.

Methods: GET (filter `status`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 1.8 Plan: `/plan`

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

### 1.9 Settings: `/settings`

Global defaults for invoicing.

Body (and resource):

`{ "cuttingDate": "2026-12-25", "dueDuration": 10, "collectDate": "2026-12-28" }`

| **Key** | **Meaning** |
|---|---|
| `cuttingDate` | Date (`YYYY-MM-DD`) the billing cycle is cut and the invoice generated |
| `dueDuration` | Number of days after the invoice date until payment is due |
| `collectDate` | Date (`YYYY-MM-DD`) the money is collected |

Settings is a single record, so the methods are:

| **Method** | **Path** | **Purpose** |
|---|---|---|
| GET | `/settings` | Get the current settings |
| POST | `/settings` | Create the settings (only if none exist; otherwise 409) |
| PUT | `/settings` | Update the settings |
| DELETE | `/settings` | Reset to defaults |

There is no `{id}`, because the record is a singleton.

### 1.10 Invoices

| **Method** | **Path** | **Query** | **Purpose** |
|---|---|---|---|
| GET | `/organization/invoice/{orgId}` | `startDate`, `endDate` | Get the existing invoice(s) of an org in that range |
| POST | `/organization/generate-invoice/{orgId}` | `startDate`, `endDate` | Generate a new invoice for the range |

*`generate-invoice` is a POST because it creates data.*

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

- `cash` is the total invoice amount. `remainingCash` is what is still unpaid.
- GET returns `data` as an **array** of invoices if several fall in the range. POST returns the single created invoice.

### 1.11 Role permissions: `/role/permissions`

#### GET `/role/permissions`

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

### 1.12 Role: `/role`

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

*The notes spell the key `permissons`. The contract fixes it to **`permissions`**.*

Resource:

`{ "id": "r1", "name": "Support", "nameAr": "الدعم", "permissions": [{ "name": "organizations", "actions": ["view"] }] }`

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`. Deleting a role that is assigned to admins returns 409.

### 1.13 Admin: `/admin`

Request: `{ "name": "Ali", "email": "ali@x.com", "password": "123456", "roleId": "r1" }`

On PUT, `password` is optional.

Resource: `{ "id": "a1", "name": "Ali", "email": "ali@x.com", "roleId": "r1", "roleName": "Support", "roleNameAr": "الدعم" }`

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 1.14 Zones: `/zones`

A zone is defined **one of two ways**, selected by `zoneType`:

1. `circle`: a center point and a radius.
2. `polygon`: a list of points forming a polygon.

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

## PART 2: ORGANIZATION ADMIN (`/api/organization`)

Every data endpoint in this part is automatically scoped to the logged-in organization. No `orgId` is sent.

### 2.1 Auth

#### POST `/login`

Request: `{ "email": "...", "password": "..." }`. Response: identical to the Super Admin login (`user` + `token`).

### 2.2 Dashboard

#### GET `/dashboard`

Query: `startDate`, `endDate`, and optional `tripStatus` (`notStarted`, `inProgress`, `finished`, `canceled`) for the graph filters.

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

*The notes had typos (`vehicelsNum`). The contract uses `vehiclesNum`.*

For the trip-status graphs, the dashboard also returns:

`"tripsByStatus": { "notStarted": 20, "inProgress": 3, "finished": 120, "canceled": 4 }`

### 2.3 Admins, roles, permissions

These work **exactly like Super Admin sections 1.11, 1.12 and 1.13**, with the same keys and shapes. They are scoped to the organization.

- GET `/role/permissions`: permissions available to org roles. This is a different list from the Super Admin's.
- `/role`: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`
- `/admin`: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`

### 2.4 Vehicle types

#### GET `/vehicles/types`

Read-only. Returns only types with `status = active`.

`{ "message": "success", "data": [{ "id": "vt1", "name": "Mini bus", "nameAr": "ميني باص" }] }`

### 2.5 Vehicles: `/vehicles`

Request (JSON; images per **0.6**):

| **Key** | **Type (request)** | **Type (response)** | **Required** |  |
|---|---|---|---|---|
| `busNum` | string | string | yes |  |
| `plateNum` | string | string | yes |  |
| `maxSeats` | integer | integer | yes |  |
| `licenseImage` | `FileUpload` | URL string | yes on create |  |
| `licenseExpiryDate` | date | date | yes |  |
| `vehicleTypeId` | string | string | yes |  |
| `busImage` | `FileUpload` | URL string \ | `null` | no |

Response: the same keys plus `id`. Image fields are **URLs**, not Base64. It also returns `vehicleTypeName` and `vehicleTypeNameAr`.

Methods: GET (filters `vehicleTypeId`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 2.6 Drivers: `/drivers`

Request (JSON; images per **0.6**):

| **Key** | **Type (request)** | **Type (response)** | **Required** |  |
|---|---|---|---|---|
| `name` | string | string | yes |  |
| `phone` | string | string | yes (unique, used for mobile login) |  |
| `password` | string | — | yes on create |  |
| `nationalId` | string | string | yes |  |
| `licenseExpiryDate` | date | date | yes |  |
| `licenseImage` | `FileUpload` | URL string | yes on create |  |
| `driverImage` | `FileUpload` | URL string \ | `null` | no |
| `nationalIdImage` | `FileUpload` | URL string \ | `null` | no |

Response: the same keys (**without** `password`) plus `id`. Image fields are **URLs**.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 2.7 Coordinators: `/coordinators`

Same as drivers **without** `licenseExpiryDate` and `licenseImage` (JSON + **0.6**):

| **Key** | **Type (request)** | **Type (response)** | **Required** |  |
|---|---|---|---|---|
| `name`, `phone`, `nationalId` | string | string | yes |  |
| `password` | string | — | yes on create |  |
| `driverImage` | `FileUpload` | URL string \ | `null` | no |
| `nationalIdImage` | `FileUpload` | URL string \ | `null` | no |

Response: the same keys (**without** `password`) plus `id`.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

*The mobile app does not tell drivers and coordinators apart. Both log in on `/api/drivers`, and both are assigned to trips. See the notes in Part 3.*

### 2.8 Students: `/students`

A student is one person in the whole platform, not a new person per school. `studentCode` is created once and never changes, including when the student moves to another organization. The name, photo, and parent phone stay with the student. The organization, grade, classroom, and zone are the school placement and change on transfer.

#### Create a new student

POST `/students` (JSON; image per **0.6**). Used only when the child does not already exist.

| **Key** | **Type (request)** | **Type (response)** | **Required** |  |
|---|---|---|---|---|
| `name` | string | string | yes |  |
| `grade` | string | string | yes |  |
| `classroom` | string | string | yes |  |
| `zoneId` | string | string | yes |  |
| `parentNum` | string | string | yes (parent phone) |  |
| `studentImage` | `FileUpload` | URL string \ | `null` | no |
| `studentCode` | not sent | string | generated |  |

Response: the same keys plus `id`, `studentCode`, `zoneName`, and `zoneNameAr`.

- `studentCode` is **generated by the server** on the first create. It is unique, read-only, and never sent in a create or update body. The organization gives this code to the parent. The parent types it in the parent app.

#### Find an existing student

GET `/students/existing`

Query: `search` (name or exact `studentCode`).

Returns students who are **not** already in this organization, including students who currently belong to another organization and students who currently belong to none. The school uses this list to choose the child instead of typing the data again.

```json
{
  "message": "success",
  "data": [
    {
      "id": "s1",
      "studentCode": "STU-0001",
      "name": "Ahmed",
      "studentImage": "https://.../s1.png",
      "parentNum": "+2012...",
      "currentOrganization": {
        "id": "o1",
        "name": "Future School",
        "nameAr": "مدرسة المستقبل"
      }
    }
  ]
}
```

`currentOrganization` is `null` when the student is not in any organization. An empty search returns an empty list. This list is not paged beyond the normal `page` and `limit`.

#### Add an existing student to this organization

POST `/students/add-existing`

```json
{
  "studentId": "s1",
  "grade": "5",
  "classroom": "A",
  "zoneId": "z9"
}
```

This places the existing student in the logged-in organization. It does not create a new student and does not change `id`, `studentCode`, `name`, `studentImage`, or `parentNum`.

- The new grade, classroom, and zone replace the previous placement.
- If the student was in another organization, that organization loses the student. Only one organization has the student at a time.
- Response: the same student resource as GET `/students/{id}`.
- 404 if `studentId` does not exist. 409 if the student is already in this organization.

#### Update, list, and remove

| **Method** | **Path** | **Behavior** |
|---|---|---|
| GET | `/students` | Students **of this organization only**. Filters: `grade`, `classroom`, `zoneId`, `search` (name or `studentCode`). |
| GET | `/students/{id}` | One student of this organization. 404 if the student is not in this organization. |
| PUT | `/students/{id}` | Updates this organization's placement and the personal data (`name`, `parentNum`, `studentImage`, `grade`, `classroom`, `zoneId`). Cannot change `studentCode`. |
| DELETE | `/students/{id}` | Removes the student from **this organization only**. The person and `studentCode` stay in the system so another organization can find and add the student later. |

While the student is in this organization, the response also includes `zoneName` and `zoneNameAr`.

### 2.9 Zones: `/zones`

Methods: **GET** (list), **GET `/{id}`**, **PUT `/{id}`** only. The org cannot create or delete zones.

The request and response shapes are the same as Super Admin 1.14. The org can edit the zones of its own city. Zones are visible to all orgs in their city.

### 2.10 Invoice: `/invoice`

#### GET `/invoice`

Query: `startDate`, `endDate`. Response: the same invoice object as Super Admin 1.10, but only for the logged-in organization (no `orgId`). `data` is an array of invoices.

### 2.11 Profile: `/profile`

#### GET `/profile`

Returns the organization's details, in the same shape as the Super Admin organization resource (1.6, without `password`).

### 2.12 Pickup points: `/pickup-points`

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

### 2.13 Routes: `/route`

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

`order` is the **track order**: the sequence the bus visits the pickup points, starting at 1. It must be unique and continuous (1, 2, 3, …) with no gaps. The driver app follows this order and cannot skip a stop.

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

### 2.14 Trips: `/trips`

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

| **Condition** | **Required** |
|---|---|
| `frequency = once` | `startDate` only (the trip date). `repeatType` and `endDate` are not sent. |
| `frequency = repeat` | `repeatType` is required |
| `repeatType = limited` | `startDate` and `endDate` |
| `repeatType = unlimited` | `startDate` only |

*`startTime` (`HH:mm`) is the scheduled start time, used by the mobile app and parent notifications.*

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

- `status` is set by the server and starts as `notStarted`. It moves to `inProgress` when the driver starts the trip, and to `finished` when the driver ends it. It cannot be sent in a request.
- `canceled` is set when the org deletes or cancels an upcoming trip. The dashboard shows `canceledRides`. DELETE on an `inProgress` trip returns 409.
- Each student is assigned to one pickup point of the trip's route (`pickupPointId`). That assignment is what the alerts in 2.15 and 3.5 are sent for.

Methods: GET (filters `status`, `rideType`, `driverId`, `vehicleId`, `startDate`, `endDate`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

### 2.15 Trip track: pickup point statuses and alerts

A trip in progress is tracked stop by stop, in the route `order`. Every pickup point on the trip has its own status, and reaching a stop produces alerts.

#### Pickup point status

| **Status** | **Meaning** |
|---|---|
| `pending` | Not reached yet, and not the next stop |
| `approaching` | The bus is exactly **one pickup point away** (the previous stop is `completed`, or this is stop 1 and the trip just started) |
| `arrived` | The bus is **at this pickup point now** |
| `completed` | The bus has left this pickup point and moved on |

Only one pickup point is `arrived` at a time, and only the stop immediately after it (or after the last `completed` stop) is `approaching`. All earlier stops are `completed`; all later stops are `pending`.

When the trip is `notStarted`, every pickup point is `pending`. Starting the trip sets stop `order = 1` to `approaching`.

#### GET `/trips/{id}/track`

Live track for the organization dashboard. Returns 409 if the trip is `notStarted`.

```json
{
  "message": "success",
  "data": {
    "tripId": "t1",
    "tripStatus": "inProgress",
    "currentPickupPointId": "p2",
    "pickupPoints": [
      {
        "pickupPointId": "p1",
        "pickupPointName": "Gate 3",
        "pickupPointNameAr": "البوابة 3",
        "order": 1,
        "status": "completed",
        "arrivedAt": "2026-12-01T05:10:00Z",
        "completedAt": "2026-12-01T05:14:00Z"
      },
      {
        "pickupPointId": "p2",
        "pickupPointName": "Gate 5",
        "pickupPointNameAr": "البوابة 5",
        "order": 2,
        "status": "arrived",
        "arrivedAt": "2026-12-01T05:22:00Z",
        "completedAt": null
      },
      {
        "pickupPointId": "p3",
        "pickupPointName": "Main Street",
        "pickupPointNameAr": "الشارع الرئيسي",
        "order": 3,
        "status": "approaching",
        "arrivedAt": null,
        "completedAt": null
      }
    ]
  }
}
```

`currentPickupPointId` is the stop whose status is `arrived`, or the `approaching` stop when the bus is between stops. It is `null` when the trip is `finished`.

#### Alerts

The server creates an alert at the two moments below. The organization reads them here; the driver app reads the same alerts in 3.5.

| **`alertType`** | **When it is created** | **Who it is for** |
|---|---|---|
| `approaching` | A pickup point becomes `approaching` (the bus is one stop away) | The students assigned to **that** pickup point, and the organization |
| `arrived` | A pickup point becomes `arrived` (the bus is at the pickup point now) | The students assigned to **that** pickup point, and the organization |

#### GET `/trips/{id}/alerts`

Query: `pickupPointId` (optional). Newest first.

```json
{
  "message": "success",
  "data": [
    {
      "id": "al2",
      "tripId": "t1",
      "alertType": "arrived",
      "pickupPointId": "p2",
      "pickupPointName": "Gate 5",
      "pickupPointNameAr": "البوابة 5",
      "order": 2,
      "students": [{ "id": "s2", "name": "Mona", "parentNum": "+2013..." }],
      "createdAt": "2026-12-01T05:22:00Z"
    },
    {
      "id": "al1",
      "tripId": "t1",
      "alertType": "approaching",
      "pickupPointId": "p2",
      "pickupPointName": "Gate 5",
      "pickupPointNameAr": "البوابة 5",
      "order": 2,
      "students": [{ "id": "s2", "name": "Mona", "parentNum": "+2013..." }],
      "createdAt": "2026-12-01T05:14:00Z"
    }
  ]
}
```

Each alert lists only the students whose `pickupPointId` is that stop, with the parent phone, so the organization can see who was notified.

The same driver actions also notify the parent app. Parent notification rules are in Part 4. `driverComing` is sent when the bus is at the stop immediately before that student's stop. `arrived` is sent when the bus is at the student's own stop. `stopUpdated` is sent for every other check on that student's trip.

## PART 3: DRIVER / COORDINATOR MOBILE APP (`/api/drivers`)

*The driver and the coordinator of the bus are **the same entity** in the app. Both log in with their phone and password. Both see the trips assigned to them, either as `driverId` or as `coordinatorId`, in the same way.*

### 3.1 Login

#### POST `/login`

`{ "phone": "+201000000000", "password": "123456" }`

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

### 3.2 Profile

#### GET `/profile`

Returns `{ id, name, phone, nationalId, image, role, organizationName }`. **`image`** is an HTTPS **URL** (or `null`), never Base64. See **0.6**.

#### PUT `/profile` (JSON)

Editable fields:

| **Key** | **Type (request)** | **Type (response)** |  |
|---|---|---|---|
| `name` | string | string |  |
| `phone` | string | string |  |
| `password` | string (optional) | never returned |  |
| `image` | `FileUpload` (optional) | URL string \ | `null` |

Omit `image` or send `null` to keep the current photo; send `FileUpload` to replace it (**0.6**). All other fields are read-only. Response: the updated profile with `image` as a URL.

### 3.3 Logout

#### POST `/logout`

No body. Invalidates the token. Response: `{ "message": "success", "data": {} }`.

### 3.4 Trips

#### GET `/trips`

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

#### GET `/trips/{id}`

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
        {
          "id": "p1",
          "pickupPointName": "Gate 3",
          "pickupPointNameAr": "البوابة 3",
          "address": "...",
          "addressAr": "...",
          "lat": 30.05,
          "lng": 31.33,
          "order": 1,
          "status": "pending",
          "arrivedAt": null,
          "completedAt": null
        }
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

#### POST `/trip/start`

`{ "tripId": "t1" }`

Sets `status` to `inProgress` and sets the first pickup point (`order = 1`) to `approaching`, which creates the first `approaching` alert (3.5). Either the driver or the coordinator of the trip can start it. Response: `{ "id": "t1", "status": "inProgress", "startedAt": "2026-12-01T05:01:00Z", "currentPickupPointId": "p1" }`.

Errors: 409 if the trip is not `notStarted` or the user already has another `inProgress` trip.

#### POST `/trip/end`

`{ "tripId": "t1" }`

Sets `status` to `finished`. Either the driver or the coordinator of the trip can end it. Response: `{ "id": "t1", "status": "finished", "endedAt": "2026-12-01T06:10:00Z" }`.

Errors: 409 if the trip is not `inProgress`.

*The path is singular (`/trip/start`, `/trip/end`, `/trip/history`, `/trip/pickup-point/...`), while the list is plural (`/trips`). Backend and mobile must follow the same spelling.*

### 3.5 Pickup point tracking

The driver moves the bus through the pickup points in `order`. The app shows the track, and each move creates the alerts in 2.15.

#### GET `/trips/{id}/track`

Same response as the organization track in 2.15. The driver uses it to show the stop list, the current stop, and each stop's status. Returns 403 if the trip is not assigned to the user, and 409 if the trip is `notStarted`.

#### POST `/trip/pickup-point/arrive`

The bus has reached the current pickup point. The stop must be `approaching`.

`{ "tripId": "t1", "pickupPointId": "p2" }`

Effects:

- That pickup point becomes `arrived` and `arrivedAt` is set.
- An `arrived` alert is created: "the bus is now at this pickup point", for the students assigned to it.
- `currentPickupPointId` becomes this stop.

Response:

```json
{
  "message": "success",
  "data": {
    "tripId": "t1",
    "pickupPointId": "p2",
    "order": 2,
    "status": "arrived",
    "arrivedAt": "2026-12-01T05:22:00Z",
    "alert": { "id": "al2", "alertType": "arrived" }
  }
}
```

Errors: 409 if the stop is not the current `approaching` stop, or the trip is not `inProgress`.

#### POST `/trip/pickup-point/complete`

The bus is leaving this pickup point. The stop must be `arrived`.

`{ "tripId": "t1", "pickupPointId": "p2" }`

Effects:

- That pickup point becomes `completed` and `completedAt` is set.
- The next pickup point (the following `order`) becomes `approaching`.
- An `approaching` alert is created for the students of that **next** stop: the bus is one pickup point away.
- If this was the last stop, no next stop is set and `currentPickupPointId` becomes `null`. The trip stays `inProgress` until `/trip/end`.

Response:

```json
{
  "message": "success",
  "data": {
    "tripId": "t1",
    "completedPickupPointId": "p2",
    "nextPickupPoint": { "pickupPointId": "p3", "order": 3, "status": "approaching" },
    "alert": { "id": "al3", "alertType": "approaching", "pickupPointId": "p3" }
  }
}
```

`nextPickupPoint` and `alert` are `null` when the completed stop was the last one.

Errors: 409 if the stop is not the current `arrived` stop, or the trip is not `inProgress`.

#### GET `/trips/{id}/alerts`

Same alert object as the organization endpoint in 2.15. The driver app lists the alerts already sent for this trip. Query: `pickupPointId` (optional).

#### Track rules

- Stops are handled strictly in `order`. Arrive and complete calls for any other stop return 409.
- A stop goes `pending` → `approaching` → `arrived` → `completed`, and never backwards.
- `/trip/end` is allowed only when every pickup point is `completed`. Otherwise it returns 409.
- Either the driver or the coordinator assigned to the trip can call arrive and complete.
- Each arrive and each complete also creates the parent notifications defined in Part 4, for every parent linked to a student on this trip.

#### GET `/trip/history`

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

## PART 4: PARENT MOBILE APP (`/api/parents`)

The parent signs up and signs in with a phone number and password. The parent links one or more children by typing the `studentCode` the organization gave them. The home screen shows today's trip for each child and the status of every pickup point as the driver checks them.

A student code may be linked to more than one parent account, so both guardians can follow the same child.

### 4.1 Sign up

#### POST `/signup`

```json
{
  "name": "Hassan",
  "phone": "+201222222222",
  "password": "123456"
}
```

| **Key** | **Type** | **Required** |
|---|---|---|
| `name` | string | yes |
| `phone` | string | yes, unique among parents |
| `password` | string | yes, minimum 6 |
| `studentCodes` | array of strings | yes, at least one |

Signup does not link a child. There is no student code and no photo in this request. The parent links a child later from inside the app with POST /children.

Response 201: the same shape as login (4.2). No children are linked yet.

### 4.2 Login

#### POST `/login`

`{ "phone": "+201222222222", "password": "123456" }`

```json
{
  "message": "success",
  "data": {
    "user": {
      "id": "pr1",
      "name": "Hassan",
      "phone": "+201222222222",
      "image": null
    },
    "token": "eyJhbGciOi..."
  }
}
```

401 for wrong credentials.

### 4.3 Profile

#### GET `/profile`

Returns `{ id, name, phone, image }`. `image` is an HTTPS URL or `null`.

#### PUT `/profile` (JSON, image per 0.6)

| **Key** | **Type (request)** | **Type (response)** |
|---|---|---|
| `name` | string | string |
| `phone` | string | string |
| `password` | string, optional | never returned |
| `image` | `FileUpload`, optional | URL string or `null` |

Omit `image` or send `null` to keep the current photo. Response: the updated profile.

### 4.4 Logout

#### POST `/logout`

No body. Invalidates the token. Response: `{ "message": "success", "data": {} }`.

### 4.5 Children

#### GET `/children`

The children linked to this parent.

```json
{
  "message": "success",
  "data": [
    {
      "id": "s1",
      "name": "Ahmed",
      "studentCode": "STU-0001",
      "image": "https://.../s1.png",
      "grade": "3",
      "classroom": "A",
      "organizationName": "Future School",
      "organizationNameAr": "مدرسة المستقبل",
      "pickupPointId": "p3"
    }
  ]
}
```

`grade`, `classroom`, `organizationName`, `organizationNameAr`, and `pickupPointId` reflect the student's current organization. They are `null` when the student is not in an organization. `pickupPointId` is the stop on today's trip, or `null` when the student has no trip today.

#### POST `/children`

This is the only way to link a child. It is used inside the app after signup, not on the signup request.

```json
{
  "students": [
    {
      "studentCode": "STU-0003",
      "studentImage": {
        "fileName": "mona.jpg",
        "mimeType": "image/jpeg",
        "base64": "..."
      }
    }
  ]
}
```

At least one student. An unknown code returns 400. A code already linked to this parent returns 409. studentImage is required for each code, same rules as signup. Response: the full children list, same as GET /children. image on each child is the photo the parent sent.

#### DELETE `/children/{studentId}`

Unlinks that child from this parent. It does not delete the student and does not change `studentCode`. Response: `{ "message": "success", "data": {} }`. 404 if that student is not linked to this parent.

### 4.6 Home

#### GET `/home`

One entry per linked child. Each entry includes today's trips and every pickup point on that trip, with the status the driver has checked.

```json
{
  "message": "success",
  "data": {
    "children": [
      {
        "id": "s1",
        "name": "Ahmed",
        "studentCode": "STU-0001",
        "image": "https://.../s1.png",
        "trips": [
          {
            "id": "t1",
            "rideName": "Morning Route 1",
            "rideNameAr": "رحلة الصباح 1",
            "rideType": "morning",
            "date": "2026-12-01",
            "startTime": "07:00",
            "status": "inProgress",
            "studentPickupPointId": "p3",
            "currentPickupPointId": "p2",
            "pickupPoints": [
              {
                "id": "p1",
                "pickupPointName": "Gate 3",
                "pickupPointNameAr": "البوابة 3",
                "order": 1,
                "status": "completed",
                "isStudentStop": false,
                "arrivedAt": "2026-12-01T05:10:00Z",
                "completedAt": "2026-12-01T05:14:00Z"
              },
              {
                "id": "p2",
                "pickupPointName": "Gate 5",
                "pickupPointNameAr": "البوابة 5",
                "order": 2,
                "status": "arrived",
                "isStudentStop": false,
                "arrivedAt": "2026-12-01T05:22:00Z",
                "completedAt": null
              },
              {
                "id": "p3",
                "pickupPointName": "Main Street",
                "pickupPointNameAr": "الشارع الرئيسي",
                "order": 3,
                "status": "pending",
                "isStudentStop": true,
                "arrivedAt": null,
                "completedAt": null
              }
            ]
          }
        ]
      }
    ]
  }
}
```

- `trips` contains today's trips for that child. Morning and afternoon are separate items. It is `[]` when the child has no trip today.
- `isStudentStop` is true only for the pickup point that child is assigned to.
- `status` uses `pending`, `approaching`, `arrived`, and `completed`. It changes when the driver checks the stop in Part 3.
- The parent cannot start a trip, check a stop, or edit a student.

### 4.7 Notifications

#### GET `/notifications`

Newest first. Query: `studentId` (optional), `page`, `limit`.

```json
{
  "message": "success",
  "data": {
    "items": [
      {
        "id": "pn1",
        "alertType": "driverComing",
        "studentId": "s1",
        "studentName": "Ahmed",
        "tripId": "t1",
        "rideName": "Morning Route 1",
        "rideNameAr": "رحلة الصباح 1",
        "pickupPointId": "p2",
        "pickupPointName": "Gate 5",
        "pickupPointNameAr": "البوابة 5",
        "order": 2,
        "createdAt": "2026-12-01T05:22:00Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 4, "totalPages": 1 }
  }
}
```

The server creates these when the driver checks a stop or starts the trip. Only parents linked to a student on that trip receive them.

| **`alertType`** | **When** | **Meaning for the parent** |
|---|---|---|
| `driverComing` | The driver marks **arrived** at the pickup point immediately before the child's stop (`order` = the child's stop order minus 1) | The bus is at the previous stop and is coming to the child's stop |
| `driverComing` | The trip starts, and the child's stop is `order` 1 (there is no previous stop) | The bus is on the way to the child's stop |
| `arrived` | The driver marks **arrived** at the child's own pickup point | The bus is now at the child's pickup point |
| `stopUpdated` | The driver marks arrived or complete on any other stop of the same trip | The track moved. The home screen shows the new status of that stop |

On a `driverComing` notification, `pickupPointId` is the stop the bus is at (the previous stop). When the child is on the first stop and the trip has just started, `pickupPointId` is the child's stop.

A parent with several children gets a separate notification per child, because each child can be assigned to a different stop.

## Final Decisions and Pending Items

### Confirmed in the meeting

1. **Paths**: PUT and DELETE use `/x/{id}` everywhere. `{id}` is a string.
2. **Settings** is a single record with no `{id}`. DELETE resets it to defaults.
3. **Zones** use an explicit `zoneType` field (`circle` or `polygon`).
4. **Trip statuses**: `notStarted`, `inProgress`, `finished`, `canceled`.
5. **Trip `startTime`** (`HH:mm`) is included.
6. **Invoice `paidStatus`**: `paid` or `unpaid` only. `generate-invoice` is a **POST**.
7. **Permission actions**: `view`, `create`, `update`, `delete`.
8. **Org `/role/permissions`** is a separate, smaller list for organization features only.
9. **Mobile app**: drivers and coordinators both log in on `/api/drivers` with phone and password. A trip has both a driver and a coordinator. Both see the trip and either can start or end it.
10. **Mobile profile PUT** editable fields: `name`, `phone`, `password`, `image`.
11. **Dates**: `cuttingDate` and `collectDate` are full dates (`YYYY-MM-DD`). `dueDuration` is a number of days.
12. **Files**: Base64 `FileUpload` in JSON on POST and PUT. Public HTTPS URLs on all responses.
13. **Language**: API messages (`message`, `errors`) are English only and there is no `Accept-Language` header. Data names are bilingual through the `Ar` keys (14).
14. **Arabic names**: every display name has an `Ar` twin key (`name` / `nameAr`, and so on). See 0.9.
15. **Lists** use the filters and pagination defined in 0.4.
16. **Typos fixed from the notes**: `permissons` to `permissions`, `vehicelsNum` to `vehiclesNum`, `vehicels` to `vehicles`, `inprogress` to `inProgress`, `Respone` to `Response`.
17. **Pickup point tracking**: `order` is the track sequence. Each stop has a status (`pending`, `approaching`, `arrived`, `completed`). An `approaching` alert fires when the bus is one stop away, and an `arrived` alert fires when the bus is at the stop. See 2.15 and 3.5.
18. **Student identity**: `studentCode` and the personal data are created once and stay the same when the student changes organization. The new organization chooses the existing student and sets grade, classroom, and zone. Only one organization has the student at a time.
19. **Parent app**: sign up and sign in with phone and password. The parent links children by one or more student codes. The home screen shows each child's stops and their live status. `driverComing` fires when the bus is at the stop before the child's stop. `arrived` fires when the bus is at the child's stop. `stopUpdated` fires for every other driver check on that trip.

### Pending

None. All items are decided.

## KIDSERO API CONTRACT (v1.3)

Version 1.3 adds financial departments, student wallets, parent plans, live tracking, trip attendance, and parent approval for a school transfer. Everything in v1.2 still applies, except the three replacements below.

### Replacements of v1.2

1. **Transfer.** `POST /students/add-existing` no longer moves a student who already belongs to another organization. It creates a transfer request. The student moves only after a linked parent accepts it.
2. **Morning trips.** The driver cannot leave a pickup point until the list of students who got on the bus at that stop is sent. Students on that stop who are not in the list are absent, and the parent sees the absence.
3. **Afternoon trips.** Starting the trip requires the list of students the driver is taking home from the school. A separate call marks each of those students as arrived home.

### 0.10 Added conventions

#### Base URL

| **App** | **Base path** |
|---|---|
| Financial department mobile app | /api/financial |

#### New enums

| **Enum** | **Values** |
|---|---|
| payoutStatus | pending, approved, rejected |
| transferStatus | pending, accepted, rejected, canceled |
| attendanceStatus | boarded, absent, toBeDropped, arrivedHome, notRiding |
| walletTransactionType | charge, purchase |
| departmentTransactionType | sale, payoutHold, payoutRejected |
| parentAlertType (added) | absent, arrivedHome, transferRequest |

#### Money

Every amount is a number with up to 2 decimal places, greater than or equal to 0. A charge, a price, and a payout amount must be greater than 0.

#### Pro plan gate

A parent plan has `includesFinancial` and `includesTracking`.

The calling parent needs an **active** subscription with `includesFinancial` for: charging a wallet, listing departments and products, blocking a category or product, and reading purchase history. Otherwise the response is **403** with message `Pro plan required`.

Bracelet payment is called by the financial department, not by the parent. It is allowed only when **at least one parent linked to that student** has an active subscription with `includesFinancial`. Otherwise **403** `Pro plan required`.

Live location and live trip-status socket events are sent to a parent only when that parent has an active subscription with `includesTracking`. The organization dashboard receives those events without a parent subscription.

Absence, arrived-home, and transfer requests are not part of the pro plan. They are always available to a linked parent.

#### Socket.IO

Socket.IO runs on the same host as the API, path `/socket.io`.

The client connects with the same access token:

`{ "auth": { "token": "<bearer token>" } }`

The server joins the socket to one room from the token:

| **Token** | **Room** |
|---|---|
| Organization user | organization:{organizationId} |
| Parent | parent:{parentId} |
| Driver or coordinator | no room until a location event is accepted for a trip |

**Driver sends** `location:update` while the trip is `inProgress`:

`{ "tripId": "t1", "lat": 30.0561, "lng": 31.3301 }`

The server checks that this driver or coordinator is assigned to that trip. The acknowledgement is `{ "ok": true }` or `{ "ok": false, "message": "..." }`. The driver app sends this whenever the device location changes during the trip.

**Server sends** `trip:location` to the organization room, and to each parent of a student on that trip who has tracking:

`{ "tripId": "t1", "lat": 30.0561, "lng": 31.3301, "recordedAt": "2026-12-07T05:21:00Z" }`

**Server sends** `trip:status` after a successful trip start, trip end, pickup arrive, pickup complete, morning boarding save, or arrived-home save:

```json
{
  "tripId": "t1",
  "tripStatus": "inProgress",
  "currentPickupPointId": "p2",
  "pickupPointId": "p2",
  "pickupPointStatus": "arrived"
}
```

`pickupPointId` and `pickupPointStatus` are `null` when the event is not about one stop (trip start of an afternoon trip, or trip end).

The organization tracking screen uses `trip:location` to move the bus and `trip:status` to refresh the stop list. It does not need to poll for those two changes.

**Server sends** these to the parent room even without a pro plan:

| **Event** | **Payload** | **When** |
|---|---|---|
| student:attendance | { "studentId", "tripId", "rideType", "status", "markedAt" } | A boarding list, an afternoon start list, or an arrived-home call changes that student |
| transfer:request | the transfer request object from 2.16 | A school asks to take this parent's child |

## PART 5: SUPER ADMIN ADDITIONS (`/api/superadmin`)

### 5.1 Dashboard count

`GET /dashboard` summary gains one key:

`"parentsNum": 40`

The other summary keys are unchanged.

### 5.2 Parents

#### GET `/parents`

Query: `page`, `limit`, `search` (name or phone), `hasActivePlan` (`true` or `false`).

```json
{
  "message": "success",
  "data": {
    "items": [
      {
        "id": "pr1",
        "name": "Hassan",
        "phone": "+201222222222",
        "image": null,
        "children": [
          {
            "id": "s1",
            "name": "Ahmed",
            "studentCode": "STU-0001",
            "organizationName": "Future School",
            "organizationNameAr": "مدرسة المستقبل"
          }
        ],
        "subscription": {
          "parentPlanId": "pp1",
          "planName": "Pro",
          "planNameAr": "برو",
          "status": "active",
          "startDate": "2026-12-01",
          "endDate": "2026-12-31",
          "includesFinancial": true,
          "includesTracking": true
        }
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 40, "totalPages": 2 }
  }
}
```

`subscription` is `null` when the parent has no active plan. This list is read-only. The super admin does not create parent accounts.

### 5.3 Parent plans

#### Resource `/parent-plans`

Request:

```json
{
  "name": "Pro",
  "nameAr": "برو",
  "description": "Wallet, purchase control, and live bus tracking",
  "descriptionAr": "المحفظة والتحكم في المشتريات وتتبع الحافلة",
  "price": 100,
  "durationDays": 30,
  "includesFinancial": true,
  "includesTracking": true,
  "status": "active"
}
```

Response: the same keys plus `id`.

| **Key** | **Type** | **Required** | **Notes** |
|---|---|---|---|
| name, nameAr | string | yes |  |
| description, descriptionAr | string | yes |  |
| price | number | yes | Greater than 0 |
| durationDays | integer | yes | Greater than 0 |
| includesFinancial | boolean | yes | Wallet, products, blocks, purchase history, bracelet pay |
| includesTracking | boolean | yes | Live location and live trip status for the parent |
| status | active or inActive | yes | Parents only see active plans |

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

DELETE returns **409** if any parent has an active subscription on this plan.

### 5.4 Payout requests

#### GET `/payouts`

Query: `page`, `limit`, `status` (`pending`, `approved`, `rejected`), `organizationId`.

```json
{
  "id": "py1",
  "amount": 500,
  "status": "pending",
  "requestedBy": "organization",
  "note": "Week 1",
  "financialDepartment": {
    "id": "fd1",
    "name": "School Supermarket",
    "nameAr": "سوبر ماركت المدرسة",
    "isOutsource": false
  },
  "organization": {
    "id": "o1",
    "name": "Future School",
    "nameAr": "مدرسة المستقبل"
  },
  "createdAt": "2026-12-07T10:00:00Z",
  "decidedAt": null,
  "rejectReason": null
}
```

`requestedBy` is `department` when the department is outsource, and `organization` when it is not.

#### POST `/payouts/{id}/approve`

No body. Status becomes `approved`. The amount stays out of the department available balance. **409** if the status is not `pending`.

#### POST `/payouts/{id}/reject`

`{ "reason": "Amount does not match the sales report" }`

`reason` is required. Status becomes `rejected`. The amount returns to the department available balance. **409** if the status is not `pending`.

## PART 6: ORGANIZATION ADDITIONS (`/api/organization`)

### 6.1 Financial departments

The organization creates the department account. The department user then works in the financial mobile app. Categories, products, and sales are not managed from this panel.

#### Resource `/financial-departments`

Request (JSON, logo per 0.6):

| **Key** | **Type (request)** | **Type (response)** | **Required** |
|---|---|---|---|
| name | string | string | yes |
| nameAr | string | string | yes |
| phone | string | string | yes, unique, used to sign in |
| password | string | never returned | yes on create, optional on update |
| isOutsource | boolean | boolean | yes |
| logo | FileUpload | URL or null | no |

Response also includes `id` and:

`"wallet": { "availableBalance": 0, "pendingPayout": 0 }`

`isOutsource` true: this department sends payout requests itself to the super admin.

`isOutsource` false: only the organization can send a payout request for this department. The department app cannot.

PUT may change `isOutsource` only when this department has no `pending` payout. Otherwise **409**.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

DELETE returns **409** if the department has products, a balance above 0, or a pending payout.

#### POST `/financial-departments/{id}/payouts`

Used only when `isOutsource` is **false**.

`{ "amount": 500, "note": "Week 1" }`

| **Key** | **Type** | **Required** |
|---|---|---|
| amount | number | yes, greater than 0 and less than or equal to availableBalance |
| note | string | no |

The amount moves from `availableBalance` to `pendingPayout`, and a `pending` payout is created with `requestedBy` = `organization`. **403** if the department is outsource. **400** if the amount is above the available balance.

#### GET `/financial-departments/{id}/payouts`

Query: `page`, `limit`, `status`. Same payout object as 5.4, limited to this department.

### 6.2 Student wallet and bracelet pay

There is no bracelet field on the student. Bracelet payment uses studentCode (server-generated, see 0.4 and v1.5).

| **Key** | **Type (request)** | **Type (response)** | **Required** |
|---|---|---|---|
| studentCode | string | string or null | no |

Program the physical bracelet with the student's studentCode as plain NDEF text when the child will pay at a department. The organization does not enter a separate id.

Every student response also includes `walletBalance` (number). It starts at 0. Only a parent charge and a department sale change it. The organization cannot edit it.

### 6.3 Add existing student, with parent approval

`GET /students/existing` is unchanged.

`POST /students/add-existing` request is unchanged:

```json
{
  "studentId": "s1",
  "grade": "5",
  "classroom": "A",
  "zoneId": "z9"
}
```

**If the student is not in any organization,** the student is added immediately, as in v1.2. Response data is the student. HTTP 201.

**If the student is already in another organization,** the student does not move. The server creates a transfer request and sends `transfer:request` to every parent linked to that student.

```json
{
  "message": "Transfer request sent to the parent",
  "data": {
    "id": "tr1",
    "status": "pending",
    "student": { "id": "s1", "name": "Ahmed", "studentCode": "STU-0001" },
    "fromOrganization": { "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل" },
    "toOrganization": { "id": "o2", "name": "Nile School", "nameAr": "مدرسة النيل" },
    "grade": "5",
    "classroom": "A",
    "zoneId": "z9",
    "createdAt": "2026-12-07T12:00:00Z",
    "decidedAt": null
  }
}
```

| **Case** | **Result** |
|---|---|
| Student already in this organization | 409 |
| Student is in another organization and has no linked parent | 409 No parent is linked to this student |
| A pending request already exists for this student | 409 |
| Parent accepts | Student moves. Grade, classroom, and zone become the values in the request. The code, name, photo, parent phone, bracelet, and wallet balance stay. The previous organization loses the student. |
| Parent rejects | Student stays in the previous organization. |
| Organization cancels | Status becomes canceled. Student stays. |

#### GET `/student-transfers`

Query: `page`, `limit`, `status`. Returns the transfer requests **to this organization**.

#### DELETE `/student-transfers/{id}`

Cancels a `pending` request created by this organization. **409** if it is no longer `pending`.

## PART 7: DRIVER ATTENDANCE (`/api/drivers`)

Pickup arrive, pickup complete, and the stop order rules in 3.5 stay as they are. This part adds who got on the bus and who arrived home.

### 7.1 Morning trip

A morning trip still starts with `POST /trip/start` and body `{ "tripId": "t1" }` only. Do not send `studentIds`.

#### POST `/trip/pickup-point/boarding`

Called after arrive, before complete, for the current stop. Morning trips only.

```json
{
  "tripId": "t1",
  "pickupPointId": "p1",
  "studentIds": ["s1"]
}
```

`studentIds` is the students from **this stop** who got on the bus. It may be empty when nobody from this stop got on. Every id must be a student assigned to this pickup point on this trip. Anyone assigned to this stop and missing from the list is `absent`.

```json
{
  "message": "success",
  "data": {
    "tripId": "t1",
    "pickupPointId": "p1",
    "boarded": [{ "id": "s1", "name": "Ahmed" }],
    "absent": [{ "id": "s2", "name": "Mona" }]
  }
}
```

Each absent student produces a parent notification `absent` and a `student:attendance` socket event. Each boarded student produces `student:attendance` with status `boarded`.

`POST /trip/pickup-point/complete` on a **morning** trip returns **409** `Boarding list is required` until this call has succeeded for that stop. **409** if the trip is afternoon, if the stop is not the current `arrived` stop, or if the trip is not `inProgress`.

Sending the list again before complete replaces the previous list for that stop.

### 7.2 Afternoon trip

#### POST `/trip/start`

```json
{
  "tripId": "t1",
  "studentIds": ["s1", "s3"]
}
```

`studentIds` is required on an afternoon trip. It is the list of students the driver is taking home from the school, and it must be a subset of the students on the trip.

| **Student** | **Status** |
|---|---|
| In studentIds | toBeDropped |
| On the trip but not in the list | notRiding |

Parents of both groups receive `student:attendance`. Parents of `notRiding` students also receive a notification with `alertType` `absent`.

The rest of start is unchanged: the trip becomes `inProgress`, and the first stop becomes `approaching`.

**400** if `studentIds` is missing on an afternoon trip. **400** if `studentIds` is sent on a morning trip.

#### POST `/trip/students/arrived-home`

Afternoon only. Called when one or more of the students on the bus have arrived home. It can be called more than once.

```json
{
  "tripId": "t1",
  "studentIds": ["s1"]
}
```

Every id must currently be `toBeDropped`. Those students become `arrivedHome`. Each one notifies the parent with `alertType` `arrivedHome` and a `student:attendance` event.

```json
{
  "message": "success",
  "data": {
    "tripId": "t1",
    "arrivedHome": [{ "id": "s1", "name": "Ahmed", "markedAt": "2026-12-07T14:10:00Z" }]
  }
}
```

**409** on a morning trip, if a student is not `toBeDropped`, or if the trip is not `inProgress`.

Ending the trip does **not** require every student to be `arrivedHome`. Students still `toBeDropped` stay in that status.

## PART 8: FINANCIAL DEPARTMENT APP (`/api/financial`)

The person created in 6.1 signs in here. All data is limited to that one department.

### 8.1 Login and profile

#### POST `/login`

`{ "phone": "+201000000001", "password": "123456" }`

```json
{
  "message": "success",
  "data": {
    "user": {
      "id": "fd1",
      "name": "School Supermarket",
      "nameAr": "سوبر ماركت المدرسة",
      "phone": "+201000000001",
      "logo": null,
      "isOutsource": false,
      "organization": { "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل" }
    },
    "token": "eyJhbGciOi..."
  }
}
```

#### POST `/logout`

No body. Invalidates the token.

#### GET `/profile`

The same `user` object as login.

#### PUT `/profile`

Editable: `name`, `nameAr`, `phone`, `password` (optional), `logo` (optional `FileUpload`). `isOutsource` is not editable here. The organization owns that flag.

### 8.2 Dashboard

#### GET `/dashboard`

Query: `startDate`, `endDate`. Both required.

```json
{
  "message": "success",
  "data": {
    "salesTotal": 1500,
    "ordersCount": 40,
    "availableBalance": 800,
    "pendingPayout": 200,
    "productsCount": 25,
    "categoriesCount": 4
  }
}
```

`salesTotal` and `ordersCount` are for the date range. The wallet numbers are the current balances, not limited to the range.

### 8.3 Categories

#### Resource `/categories`

Request: `{ "name": "Drinks", "nameAr": "مشروبات" }`

Response: the same keys plus `id`.

Methods: GET, GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

DELETE returns **409** if any product still uses the category.

### 8.4 Products and variations

#### Resource `/products`

Request (JSON, image per 0.6):

```json
{
  "name": "Juice",
  "nameAr": "عصير",
  "categoryId": "cat1",
  "isActive": true,
  "image": null,
  "variations": [
    { "id": "var1", "name": "Small", "nameAr": "صغير", "price": 10, "isActive": true },
    { "name": "Large", "nameAr": "كبير", "price": 15, "isActive": true }
  ]
}
```

| **Key** | **Type** | **Required** |
|---|---|---|
| name, nameAr | string | yes |
| categoryId | string | yes |
| isActive | boolean | yes |
| image | FileUpload on write, URL or null on read | no |
| variations | array, at least one | yes |
| variations[].name, nameAr | string | yes |
| variations[].price | number greater than 0 | yes |
| variations[].isActive | boolean | yes |

The price is on the variation, not on the product. There is no product without a variation.

On PUT, a variation that includes `id` is updated. A variation without `id` is created. A variation that is omitted is deleted. DELETE of a variation that was already sold returns **409**; set `isActive` to false instead.

Response adds `id` on the product and on each variation, plus `categoryName` and `categoryNameAr`. `image` is a URL or `null`.

Methods: GET (filters `categoryId`, `isActive`), GET `/{id}`, POST, PUT `/{id}`, DELETE `/{id}`.

DELETE of a product that was already sold returns **409**. Set `isActive` to false instead.

### 8.5 Pay with the bracelet

#### POST `/pay/scan`

```json
{
  "studentCode": "STU-0001"
}
```

| **Rule** | **Result** |
|---|---|
| Student code not found, or the student is not in this organization | 404 |
| No linked parent has an active financial plan | 403 Pro plan required |
| The product, its variation, or its category is blocked for this student | 403 Purchase blocked |
| The variation is inactive or not part of the product | 400 |
| Total is greater than walletBalance | 400 Insufficient balance |
| quantity is less than 1, or items is empty | 400 |

Scanning does not take money and does not create a purchase. The response is the child the bracelet belongs to, including studentImage. The department shows that photo first. The cashier confirms the payment only after the photo matches the child, or rejects it if the bracelet looks stolen.

```json
{
  "message": "success",
  "data": {
    "student": {
      "id": "s1",
      "name": "Ahmed",
      "studentCode": "STU-0001",
      "studentImage": "https://cdn.kidsero.com/uploads/students/s1.jpg"
    }
  }
}
```

studentImage is the photo the parent uploaded when linking this code inside the app. It is null only when no parent has linked this code. 404 if the code is unknown or the student is not in this organization.

#### POST `/pay`

```json
{
  "studentCode": "STU-0001",
  "items": [
    { "productId": "prod1", "variationId": "var1", "quantity": 2 }
  ]
}
```

The department app calls this only after scan, and only after the cashier has seen the photo and confirmed it is the child. This is the call that charges the wallet. The total is the sum of variation.price times quantity. The student wallet decreases by the total and the department availableBalance increases by the total. Idempotency-Key is required, as in section 12. The response data is the purchase, with status accepted, and the same student object as the scan, including studentImage.

#### POST `/pay/reject`

```json
{
  "studentCode": "STU-0001"
}
```

The cashier calls this after scan, instead of confirm, when the person with the bracelet is not the child in the photo. Reject does not charge the wallet and does not create a sale. Every parent linked to this student receives a notification with alertType braceletUsedByOther. It means someone other than their child used the bracelet. tripId is null. studentId is this student. If no parent is linked, the rejection is still accepted and no notification is sent.

### 8.6 Wallet and payout

#### GET `/wallet`

```json
{
  "message": "success",
  "data": { "availableBalance": 800, "pendingPayout": 200 }
}
```

#### GET `/wallet/transactions`

Query: `page`, `limit`, `startDate`, `endDate`.

```json
{
  "id": "dt1",
  "type": "sale",
  "amount": 20,
  "referenceId": "pu1",
  "createdAt": "2026-12-07T11:05:00Z"
}
```

`type` is `sale`, `payoutHold`, or `payoutRejected`. `payoutHold` is a negative movement into a pending payout. `payoutRejected` is the amount coming back.

#### POST `/payouts`

Same body as 6.1: `{ "amount": 500, "note": "Week 1" }`.

Allowed only when `isOutsource` is **true**. The request goes directly to the super admin. **403** when `isOutsource` is false, with message `The organization requests payouts for this department`.

The amount moves from `availableBalance` to `pendingPayout`.

#### GET `/payouts`

Query: `page`, `limit`, `status`. This department's payouts only. Same object as 5.4.

### 8.7 Reports

#### GET `/reports`

Query: `startDate`, `endDate`. Both required.

```json
{
  "message": "success",
  "data": {
    "totalSales": 1500,
    "ordersCount": 40,
    "byCategory": [
      { "categoryId": "cat1", "name": "Drinks", "nameAr": "مشروبات", "quantity": 30, "total": 400 }
    ],
    "byProduct": [
      {
        "productId": "prod1",
        "name": "Juice",
        "nameAr": "عصير",
        "variationId": "var1",
        "variationName": "Small",
        "variationNameAr": "صغير",
        "quantity": 20,
        "total": 200
      }
    ]
  }
}
```

## PART 9: PARENT ADDITIONS (`/api/parents`)

### 9.1 Plans and subscription

#### GET `/parent-plans`

No pro check. Returns active plans only.

```json
{
  "message": "success",
  "data": [
    {
      "id": "pp1",
      "name": "Pro",
      "nameAr": "برو",
      "description": "Wallet, purchase control, and live bus tracking",
      "descriptionAr": "المحفظة والتحكم في المشتريات وتتبع الحافلة",
      "price": 100,
      "durationDays": 30,
      "includesFinancial": true,
      "includesTracking": true
    }
  ]
}
```

#### POST `/subscribe`

The parent app completes payment first, then calls this with the receipt id.

`{ "parentPlanId": "pp1", "paymentReference": "receipt-88421" }`

| **Key** | **Type** | **Required** |
|---|---|---|
| parentPlanId | string | yes, an active plan |
| paymentReference | string | yes, the receipt id from the payment |

```json
{
  "message": "success",
  "data": {
    "id": "sub1",
    "parentPlanId": "pp1",
    "planName": "Pro",
    "planNameAr": "برو",
    "price": 100,
    "paymentReference": "receipt-88421",
    "status": "active",
    "includesFinancial": true,
    "includesTracking": true,
    "startDate": "2026-12-07",
    "endDate": "2027-01-06"
  }
}
```

`endDate` is `startDate` plus `durationDays`. **409** if this parent already has an active subscription. **404** if the plan is missing or inactive. The same `paymentReference` cannot be used twice (**409**).

#### GET `/subscription`

Returns the object above, or `data: null` when there is no active subscription. An ended subscription is not returned here. The parent subscribes again after `endDate`.

### 9.2 Wallet charge

#### GET `/wallet`

Query: `studentId`, required, and the student must be linked to this parent. Requires financial access.

```json
{
  "message": "success",
  "data": {
    "studentId": "s1",
    "studentName": "Ahmed",
    "walletBalance": 50
  }
}
```

#### POST `/wallet/charge`

Requires financial access.

```json
{
  "studentId": "s1",
  "amount": 100,
  "paymentReference": "receipt-99001"
}
```

The student must be linked to this parent. `amount` is greater than 0. `paymentReference` cannot be reused.

```json
{
  "message": "success",
  "data": {
    "transactionId": "wt1",
    "studentId": "s1",
    "amount": 100,
    "walletBalance": 150,
    "createdAt": "2026-12-07T09:00:00Z"
  }
}
```

#### GET `/wallet/transactions`

Query: `studentId` (required), `page`, `limit`, `startDate`, `endDate`. Requires financial access.

```json
{
  "id": "wt1",
  "type": "charge",
  "amount": 100,
  "createdAt": "2026-12-07T09:00:00Z"
}
```

`type` is `charge` or `purchase`. A purchase amount is what left the wallet.

### 9.3 Department products

Requires financial access. The parent sees departments that belong to the current organization of a linked child.

#### GET `/departments`

```json
{
  "message": "success",
  "data": [
    {
      "id": "fd1",
      "name": "School Supermarket",
      "nameAr": "سوبر ماركت المدرسة",
      "logo": "https://cdn.kidsero.com/storage/fd1.png",
      "organizationId": "o1",
      "organizationName": "Future School",
      "organizationNameAr": "مدرسة المستقبل"
    }
  ]
}
```

#### GET `/departments/{id}/products`

Query: `studentId` (required), `categoryId` (optional).

The parent must have that student linked, and the department must belong to that student's current organization. Otherwise **404**.

```json
{
  "message": "success",
  "data": [
    {
      "id": "prod1",
      "name": "Juice",
      "nameAr": "عصير",
      "image": null,
      "categoryId": "cat1",
      "categoryName": "Drinks",
      "categoryNameAr": "مشروبات",
      "isBlocked": false,
      "variations": [
        {
          "id": "var1",
          "name": "Small",
          "nameAr": "صغير",
          "price": 10,
          "isBlocked": false
        }
      ]
    }
  ]
}
```

Only active products and active variations are returned. `isBlocked` is true when the parent blocked that product, or blocked its category, for this student.

#### GET `/departments/{id}/categories`

```json
{
  "message": "success",
  "data": [
    { "id": "cat1", "name": "Drinks", "nameAr": "مشروبات" }
  ]
}
```

### 9.4 Purchase blocks

Requires financial access.

#### POST `/blocks`

`{ "studentId": "s1", "categoryId": "cat1", "productId": null }`

Send **either** `categoryId` or `productId`, and the other as `null`. The student must be linked. The category or product must belong to a department of the student's current organization.

A category block stops every product in that category. A product block stops that product only.

Response:

```json
{
  "id": "bl1",
  "studentId": "s1",
  "categoryId": "cat1",
  "categoryName": "Drinks",
  "categoryNameAr": "مشروبات",
  "productId": null,
  "productName": null,
  "productNameAr": null
}
```

**409** if the same block already exists.

#### GET `/blocks`

Query: `studentId`, required. Returns the array of block objects.

#### DELETE `/blocks/{id}`

Removes that block. **404** if it is not owned by this parent. Response data is `{}`.

### 9.5 Purchase history

#### GET `/purchases`

Query: studentId (required), page, limit, startDate, endDate. Requires financial access. Each item includes status: accepted or rejected. rejectReason is null when the purchase was accepted. When it was rejected, rejectReason is Daily limit exceeded, Purchase blocked, or Insufficient balance. A rejected purchase is stored and listed here. It was not taken from the wallet, and it was not added to the department balance.

```json
{
  "message": "success",
  "data": {
    "items": [
      {
        "id": "pu1",
        "studentId": "s1",
        "studentName": "Ahmed",
        "status": "accepted",
        "rejectReason": null,
        "department": {
          "id": "fd1",
          "name": "School Supermarket",
          "nameAr": "سوبر ماركت المدرسة"
        },
        "items": [
          {
            "productName": "Juice",
            "productNameAr": "عصير",
            "variationName": "Small",
            "variationNameAr": "صغير",
            "quantity": 2,
            "unitPrice": 10,
            "lineTotal": 20
          }
        ],
        "total": 20,
        "createdAt": "2026-12-07T11:05:00Z"
      },
      {
        "id": "pu2",
        "studentId": "s1",
        "studentName": "Ahmed",
        "status": "rejected",
        "rejectReason": "Daily limit exceeded",
        "department": {
          "id": "fd1",
          "name": "School Supermarket",
          "nameAr": "سوبر ماركت المدرسة"
        },
        "items": [
          {
            "productName": "Juice",
            "productNameAr": "عصير",
            "variationName": "Large",
            "variationNameAr": "كبير",
            "quantity": 1,
            "unitPrice": 15,
            "lineTotal": 15
          }
        ],
        "total": 15,
        "createdAt": "2026-12-07T11:20:00Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 2, "totalPages": 1 }
  }
}
```

### 9.6 Attendance

No pro check. This is how the parent sees an absence or a drop-off.

#### GET `/attendance`

Query: `studentId` (required), `date` (required).

```json
{
  "message": "success",
  "data": [
    {
      "tripId": "t1",
      "rideName": "Morning Route 1",
      "rideNameAr": "رحلة الصباح 1",
      "rideType": "morning",
      "date": "2026-12-07",
      "status": "absent",
      "pickupPointId": "p1",
      "pickupPointName": "Gate 3",
      "pickupPointNameAr": "البوابة 3",
      "markedAt": "2026-12-07T05:20:00Z"
    }
  ]
}
```

`status` is `boarded`, `absent`, `toBeDropped`, `arrivedHome`, or `notRiding`. The array is empty when the student has no attendance mark that day. One trip produces one row.

`GET /home` is unchanged, and each of today's trips gains `attendanceStatus` with the same values, or `null` when the driver has not marked this student yet.

### 9.7 Transfer requests

No pro check.

#### GET `/transfer-requests`

Returns pending requests for students linked to this parent. Same object as 6.3.

#### POST `/transfer-requests/{id}/accept`

No body. The student moves to the requesting organization, as described in 6.3. Response is the transfer request with `status` `accepted` and `decidedAt` set.

#### POST `/transfer-requests/{id}/reject`

No body. The student stays. Response status is `rejected`.

Only a parent linked to that student can call these. If more than one parent is linked, the first decision stands. The other parent receives **409**. **409** if the request is not `pending`. **404** if it is not for one of this parent's children.

### 9.8 Notifications added

`GET /notifications` gains these `alertType` values. The object is the same shape as 4.7, and `pickupPointId` is `null` for a transfer.

| **alertType** | **When** |
|---|---|
| absent | Morning: the student was not in the boarding list for their stop. Afternoon: the student was not in the list the driver took from the school. |
| arrivedHome | Afternoon: the driver marked this student as arrived home. |
| transferRequest | An organization asked to take this student. tripId is null. The id of the request is referenceId. |

`referenceId` is added to every notification object. For a transfer it is the transfer request id. For the other types it is `null` unless noted.

### Decisions added in v1.3

1. **Financial department** is created by the organization, with `isOutsource`. Outsource departments request payouts themselves. Other departments do not. The organization requests those payouts. The super admin approves or rejects. Rejected money returns to the department balance.
2. **Student bracelet** `studentCode` is set by the organization. The student wallet is charged by the parent and spent at the department.
3. **Parent pro plan** is required for wallet, product listing, purchase blocks, purchase history, bracelet payment, and for receiving live location and live trip status. Absence, drop-off, and transfer approval do not need the plan.
4. **Live tracking** uses Socket.IO events `location:update`, `trip:location`, and `trip:status`.
5. **Morning boarding list** is required before leaving a pickup point. Students left off the list are absent.
6. **Afternoon start list** is the students the driver is taking home. `POST /trip/students/arrived-home` marks who arrived home. Ending the trip does not wait for that mark.
7. **School transfer** of a student who already has an organization waits for a linked parent to accept or reject. A student with no organization is added immediately. A student with no linked parent cannot be transferred.

## KIDSERO API CONTRACT (v1.4)

Version 1.4 assigns a school plan when an organization is created, and adds payment methods for parent plans. Everything in v1.2 and v1.3 still applies, except the subscribe call in 9.1. `paymentReference` is no longer sent. Section 11.3 replaces it.

### 10. Organization plan

The plans here are the school plans in section 1.8 (`/plan`), not the parent plans in section 5.3.

#### GET `/plan/select`

Used by the add-organization and edit-organization screens. It does not return the full plan.

Query: none. Only plans with `status` implied active are returned. Plans in this API have no status field today, so every plan is returned. The list is not paginated.

```json
{
  "message": "success",
  "data": [
    { "id": "pl1", "name": "Basic", "nameAr": "الأساسية" }
  ]
}
```

The only keys are `id`, `name`, and `nameAr`. Price, features, and limits are not included.

#### Create and edit

`POST /organization` requires `planId`. `PUT /organization/{id}` may send `planId` to set the plan on an organization that has none, or to change the current plan.

| **Key** | **Type** | **Required** |
|---|---|---|
| planId | string | yes on create, optional on update |

`planId` must be an id from `GET /plan/select`. An unknown id returns **400**.

The organization response adds:

```json
"planId": "pl1",
"planName": "Basic",
"planNameAr": "الأساسية"
```

On an organization created before this version, these three are `null` until a plan is saved with `PUT /organization/{id}`.

Deleting a plan that is still assigned to an organization returns **409**.

### 11. Payment methods (`/api/superadmin`)

A payment method is how a parent pays for a parent plan. `type` is `manual` or `integration`.

#### 11.1 Shared fields

| **Key** | **Manual** | **Integration** | **Response** |
|---|---|---|---|
| name | required | required | returned |
| nameAr | required | required | returned |
| logo | optional FileUpload | optional FileUpload | URL or null |
| type | manual | integration | returned |
| isActive | required boolean | required boolean | returned |

Parents only see methods with `isActive` true.

`type` cannot be changed on PUT. Create a new method instead. A change attempt returns **400**.

#### 11.2 Manual method

No gateway fields. Sending `secretKey`, `publicKey`, `integrationId`, `hmac`, `callbackUrl`, `environment`, or `isDefault` returns **400**.

```json
{
  "name": "Bank transfer",
  "nameAr": "تحويل بنكي",
  "type": "manual",
  "isActive": true,
  "logo": null
}
```

The parent pays outside the app, uploads a receipt, and the super admin approves or rejects it. See 11.5.

#### 11.3 Integration method

These fields match the gateway screen. All of them are required when `type` is `integration`.

| **Key** | **Type** | **Notes** |
|---|---|---|
| environment | test or live | The screen value TEST is test. LIVE is live. |
| isActive | boolean | Inactive methods are hidden from parents |
| isDefault | boolean | Only one integration method can be the default. Saving true clears isDefault on every other method |
| secretKey | string | Write-only. Never returned after save |
| publicKey | string | Returned to the parent app so it can start the payment |
| integrationId | string | Gateway integration id |
| hmac | string | Write-only. The server uses it to verify the gateway callback |
| callbackUrl | string | Absolute URL the gateway calls with the payment result |

```json
{
  "name": "Card gateway",
  "nameAr": "بوابة البطاقات",
  "type": "integration",
  "isActive": true,
  "isDefault": true,
  "environment": "test",
  "logo": null,
  "secretKey": "stored-on-the-server",
  "publicKey": "pk_test_example",
  "integrationId": "5966344",
  "hmac": "stored-on-the-server",
  "callbackUrl": "https://api.kidsero.com/api/payments/callback"
}
```

GET and the response after POST or PUT never include `secretKey` or `hmac`. They include `hasSecretKey` and `hasHmac` as booleans. PUT without `secretKey` keeps the stored secret. The same rule applies to `hmac`. Sending an empty string clears nothing; omit the key to keep the old value.

`isDefault` is false for every manual method.

#### 11.4 CRUD

| **Method** | **Path** | **Behavior** |
|---|---|---|
| GET | /payment-methods | Paginated list. Query: page, limit, type, isActive |
| GET | /payment-methods/{id} | One method, without secrets |
| POST | /payment-methods | Create. HTTP 201 |
| PUT | /payment-methods/{id} | Update. Logo follows section 0.6 |
| DELETE | /payment-methods/{id} | **409** if a payment in pending still uses it |

#### 11.5 Parent payment and approval

This replaces `POST /subscribe` in section 9.1.

#### GET `/payment-methods` on `/api/parents`

Active methods only. No pagination.

Manual item: `id`, `name`, `nameAr`, `logo`, `type`.

Integration item: those keys plus `publicKey`, `integrationId`, `environment`, and `isDefault`.

`secretKey`, `hmac`, and `callbackUrl` are never in this response.

#### POST `/subscribe` on `/api/parents`

```json
{
  "parentPlanId": "pp1",
  "paymentMethodId": "pm1",
  "receipt": null
}
```

| **Rule** | **Result** |
|---|---|
| paymentMethodId is missing, inactive, or unknown | 400 |
| Method is manual and receipt is missing | 400. receipt is a FileUpload (section 0.6) |
| Method is integration and receipt is sent | 400 |
| Parent already has an active subscription | 409 |
| Plan is missing or inactive | 404 |

**Manual.** The response payment status is `pending`. The plan does not start. The receipt is stored as a URL.

**Integration.** The response payment status is `processing`. The plan does not start yet. The parent app uses `publicKey`, `integrationId`, and `environment` to open the gateway. The gateway then calls `callbackUrl`.

Callback body is the gateway's own payload. The server checks it with the stored HMAC. A valid success sets the payment to `paid` and starts the subscription: `startDate` is that day, `endDate` is `startDate` plus `durationDays`. A valid failure sets the payment to `failed` and does not start a subscription. An invalid HMAC returns **400** and does not change the payment.

The callback route is public. It does not use the parent token. It is the `callbackUrl` saved on that integration method.

Subscribe response `data`:

```json
{
  "paymentId": "pay1",
  "status": "pending",
  "amount": 100,
  "paymentMethod": { "id": "pm1", "name": "Bank transfer", "type": "manual" },
  "receipt": "https://cdn.kidsero.com/storage/receipts/pay1.jpg",
  "subscription": null
}
```

`subscription` is `null` until the plan starts. After an approved manual payment or a successful callback, it is the subscription object from section 9.1, with `paymentReference` removed. The payment id is the reference.

#### GET `/parent-payments` on `/api/superadmin`

Query: `page`, `limit`, `status` (`pending`, `approved`, `rejected`, `processing`, `paid`, `failed`), `type` (`manual`, `integration`).

```json
{
  "id": "pay1",
  "status": "pending",
  "amount": 100,
  "receipt": "https://cdn.kidsero.com/storage/receipts/pay1.jpg",
  "createdAt": "2026-12-08T14:00:00Z",
  "decidedAt": null,
  "rejectReason": null,
  "parent": { "id": "pr1", "name": "Hassan", "phone": "+201222222222" },
  "parentPlan": { "id": "pp1", "name": "Pro", "nameAr": "برو", "price": 100 },
  "paymentMethod": { "id": "pm1", "name": "Bank transfer", "nameAr": "تحويل بنكي", "type": "manual" }
}
```

`receipt` is `null` for an integration payment.

#### POST `/parent-payments/{id}/approve`

No body. Only a `manual` payment in `pending`. Status becomes `approved`. The subscription starts on the approval day for `durationDays`. **409** otherwise.

If the parent already has an active subscription at approval time, the response is **409** and the payment stays `pending`.

#### POST `/parent-payments/{id}/reject`

`{ "reason": "Receipt is unreadable" }`

`reason` is required. Only a `manual` payment in `pending`. Status becomes `rejected`. No subscription is created. **409** otherwise.

### Decisions added in v1.4

1. **School plan.** Creating an organization requires `planId`. An existing organization gets or changes its plan with `PUT /organization/{id}`. The dropdown calls `GET /plan/select` and receives only `id`, `name`, and `nameAr`.
2. **Payment methods.** `manual` stores name, Arabic name, logo, and active flag. The parent uploads a receipt and the super admin approves or rejects it. The plan starts only on approval.
3. **Integration methods.** The gateway record stores environment (`test` or `live`), logo, active, default, secret key, public key, integration id, HMAC, and callback URL. Only one integration method is the default. Secret key and HMAC are never returned. The plan starts only after a valid successful gateway callback.

## KIDSERO API CONTRACT (v1.5)

Version 1.5 adds the super-admin student list, wallet totals on the parent list, schools with and without a plan, and Paymob checkout for wallet charges. It also defines the `Idempotency-Key` header.

`POST /api/parents/wallet/charge` no longer accepts `paymentReference`. It uses `paymentMethodId` and, for a manual method, a receipt. That replaces the charge request in section 9.2.

The integration response of `POST /api/parents/subscribe` in section 11.5 also gains the `checkout` object defined in section 14. The manual subscribe flow is unchanged.

Every response below uses the envelope from section 0.3. The JSON examples are the `data` value.

### 12. Idempotency-Key

Header name: `Idempotency-Key`

The value is 8 to 128 characters and must match `^[A-Za-z0-9_.:-]+$`. Any other value returns **400**.

The key is stored for the authenticated actor, scoped as `panel:actorId`, for 24 hours.

| **Case** | **Result** |
|---|---|
| Same key and the same request body | The stored response is returned again. The response includes the header Idempotent-Replay: true. The action is not run again. |
| Same key and a different request body | **422** |
| Same key while the first request is still running | **409** |
| The first request failed or was rolled back | The key is not consumed. The client may retry it. |

| **Endpoint** | **Header** |
|---|---|
| POST /api/financial/pay | Required. **400** if it is missing. |
| POST /api/parents/wallet/charge | Optional |
| POST /api/financial/payouts | Optional |
| POST /api/organization/financial-departments/{id}/payouts | Optional |

### 13. Super admin lists

#### GET `/students`

Permission: `students` with action `view` (`students:view`). A caller without it receives **403**.

Query: `page`, `limit` (maximum 100), `search`, `organizationId`.

`search` matches `name`, `studentCode`, and `parentNum`. `organizationId` is optional. When it is sent, only students currently in that organization are returned.

```json
{
  "items": [
    {
      "id": "s1",
      "name": "Ahmed",
      "studentCode": "STU-0001",
      "grade": "G5",
      "classroom": "A",
      "parentNum": "+201222222222",
      "studentImage": "https://cdn.kidsero.com/uploads/students/s1.png",
      "walletBalance": 50,
      "zoneId": "z1",
      "zoneName": "Maadi",
      "zoneNameAr": "المعادي",
      "organizationId": "o1",
      "organizationName": "Future School",
      "organizationNameAr": "مدرسة المستقبل",
      "organization": {
        "id": "o1",
        "name": "Future School",
        "nameAr": "مدرسة المستقبل",
        "logo": null,
        "status": "active"
      }
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

When the student is not in an organization, `organization` and `organizationId` are `null`. `organizationName`, `organizationNameAr`, `grade`, `classroom`, `zoneId`, `zoneName`, and `zoneNameAr` are `null` as well. `studentCode`, `name`, `parentNum`, `studentImage`, and `walletBalance` stay.

#### GET `/parents`

Each parent item from section 5.2 gains `wallet`, and each child gains `walletBalance`.

`wallet.amount` is the sum of `walletBalance` for the children linked to that parent.

```json
{
  "id": "pr1",
  "name": "Hassan",
  "phone": "+201222222222",
  "image": null,
  "wallet": { "amount": 75.5 },
  "children": [
    {
      "id": "s1",
      "name": "Ahmed",
      "studentCode": "STU-0001",
      "walletBalance": 50,
      "organizationName": "Future School",
      "organizationNameAr": "مدرسة المستقبل"
    }
  ],
  "subscription": null
}
```

The list query and the subscription object are unchanged. A child who is not in an organization has `organizationName` and `organizationNameAr` set to `null`.

#### GET `/subscribers`

Permission: `plans` with action `view` (`plans:view`). A caller without it receives **403**.

There is no pagination. `data` is:

```json
{
  "subscribers": [
    {
      "id": "o1",
      "name": "Green School",
      "nameAr": "مدرسة الخضراء",
      "email": "info@greenschool.com",
      "phone": "+201000000000",
      "logo": null,
      "status": "active",
      "plan": {
        "id": "pl1",
        "name": "Basic",
        "nameAr": "الأساسية",
        "pricePerStudent": 10.5,
        "pricePerVehicle": 100,
        "features": ["Live tracking"],
        "featuresAr": ["التتبع المباشر"],
        "freeStudentLimit": 20,
        "freeVehicleLimit": 1
      }
    }
  ],
  "organizationsWithoutPlan": [
    {
      "id": "o2",
      "name": "New School",
      "nameAr": "المدرسة الجديدة",
      "email": "info@newschool.com",
      "phone": "+201111111111",
      "logo": null,
      "status": "active"
    }
  ]
}
```

`subscribers` are organizations that have a plan. `organizationsWithoutPlan` are organizations whose plan is still empty.

#### GET `/parent-payments`

Query gains optional `purpose`: `subscription` or `wallet`. The other filters in section 11.5 stay.

Each item gains `purpose` and `student`.

| **purpose** | **parentPlan** | **student** |
|---|---|---|
| subscription | The plan object from section 11.5 | null |
| wallet | null | { "id", "name", "studentCode" } |

`POST /parent-payments/{id}/approve` and `POST /parent-payments/{id}/reject` accept both purposes. Both still require a manual payment in `pending`. Integration payments are not approved here.

Approving a wallet payment credits that student's wallet by `amount`, writes a wallet transaction of type `charge`, and sends the parent a notification with `alertType` `paymentApproved`. Rejecting it does not credit the wallet and does not write that transaction.

Approving a subscription payment still starts the subscription, as in section 11.5.

`paymentApproved` is added to the parent notification types in section 9.8. `referenceId` is the payment id. `studentId` is the child who was credited. `tripId` is `null`.

### 14. Charge a student wallet

#### POST `/wallet/charge` on `/api/parents`

Optional header: `Idempotency-Key` (section 12).

Requires an active parent subscription with `includesFinancial`. The student must be linked to this parent.

```json
{
  "studentId": "s1",
  "amount": 100.25,
  "paymentMethodId": "pm1",
  "receipt": {
    "fileName": "receipt.png",
    "mimeType": "image/png",
    "base64": "..."
  }
}
```

| **Rule** | **Result** |
|---|---|
| Method type is manual and receipt is missing | **400**. The file must be jpeg, jpg, or png, and at most 5 MB. |
| Method type is integration and receipt is sent | **400**. Send null or omit receipt. |
| paymentMethodId is missing, inactive, or unknown | **400** |
| amount is not greater than 0 | **400** |
| The student is not linked to this parent | **404** |

**Manual.** Status is `pending`. The wallet is not credited until the super admin approves the payment.

**Integration.** Status is `processing`. The response includes `checkout` for Paymob Unified Checkout. The wallet is credited only when the verified Paymob callback succeeds. A failed callback does not credit the wallet. The callback rules in section 11.5 apply, with `purpose` `wallet` instead of starting a subscription.

Response HTTP 201. `data`:

```json
{
  "paymentId": "pay2",
  "studentId": "s1",
  "status": "pending",
  "amount": 100.25,
  "paymentMethod": { "id": "pm1", "name": "Bank transfer", "type": "manual" },
  "receipt": "https://cdn.kidsero.com/uploads/receipts/pay2.png"
}
```

For an integration method, `receipt` is `null` and `checkout` is included:

```json
"checkout": {
  "paymentMethodId": "pm1",
  "publicKey": "pk_test_example",
  "integrationId": "5966344",
  "environment": "test",
  "clientSecret": "client-secret-from-paymob",
  "checkoutUrl": "https://eg.checkout.paymob.com/unifiedcheckout/example"
}
```

`checkout` is omitted for a manual method.

The same `checkout` object is included on `POST /subscribe` when the chosen method is an integration. It is omitted when that method is manual.

`GET /wallet/transactions` shows the `charge` row only after the manual approval or the successful callback. Creating the pending payment does not add that row.

### 14A. Bracelet pay uses studentCode

This replaces `braceletNfcId` with `studentCode` for bracelet payment.

#### 14A.1 Student record

Remove braceletNfcId from student create and update. studentCode remains server-generated on first create, unique, read-only, never sent in create or update body. walletBalance is unchanged.

#### 14A.2 `POST /pay` on `/api/financial`

Request body uses studentCode instead of braceletNfcId:

```json
{ "studentCode": "STU-0001", "items": [ { "productId": "prod1", "variationId": "var1", "quantity": 2 } ] }
```

The department looks up the student by studentCode. The student must belong to the logged-in department organization. All other pay rules from section 8.5 stay the same.

404 when the student code is unknown or the student is not in this organization.

Client note: The financial app reads studentCode from the bracelet (NDEF text) or manual entry, then calls POST /pay. The tag does not call the API.

### Decisions added in v1.5

1. **All students.** The super admin lists every student, including which organization they are in. A student outside every organization has an empty organization.
2. **Parent wallet total.** The parent list shows the sum of the linked children's wallet balances, and each child shows their own balance.
3. **Wallet top-up.** `paymentReference` is removed. Manual top-up waits for receipt approval. Integration top-up uses Paymob checkout and is credited by the verified callback.
4. **One payment queue.** Subscription payments and wallet payments are the same super-admin queue, distinguished by `purpose`.
5. **Schools and plans.** `GET /subscribers` returns organizations that have a plan and organizations that do not.
6. **Idempotency.** `POST /api/financial/pay` requires `Idempotency-Key`. Wallet charge and both payout creates accept it. The key lasts 24 hours for that signed-in user.
7. **Bracelet.** Organizations do not assign a separate NFC id. When a child needs a payment bracelet, program the tag with the same studentCode already on the student record and used by parents to link the child.

## KIDSERO API CONTRACT (v1.6)

Version 1.6 adds spreadsheet import for dashboard data entry, an alternative parent phone, a daily purchase limit, and a note on a generated invoice.

Trips are not imported. A trip is created only from the trip screen.

### 15. Import rows

Before filling a sheet, the user downloads the template for that table. The template is an Excel file whose first row is the column names below, in that order, and it has no data rows. The user fills that file. The screen checks that the uploaded headers are exactly the template headers, then sends the rows as JSON. The filled Excel file is not uploaded. A sheet whose headers do not match the template is not sent.

GET /{resource}/import-template returns that file. Every import in this section has this GET on the same panel. Example: GET /students/import-template and GET /drivers/import-template. The response is the file, not the JSON envelope. Content-Type is application/vnd.openxmlformats-officedocument.spreadsheetml.sheet. The file name is {resource}-import-template.xlsx. The screen offers this download on every import action.

`POST /{resource}/import` on the panel that already creates that resource.

```json
{
  "rows": [
    { "name": "Ahmed", "grade": "G5", "classroom": "A", "zoneId": "z1", "parentNum": "+201222222222" }
  ]
}
```

| **Rule** | **Result** |
|---|---|
| rows is missing or empty | **400** |
| More than 500 rows | **400** |
| A required column is missing or blank | That row fails. Other rows are still processed. |
| A value is invalid or a referenced id does not belong to this account | That row fails. |
| The row is valid | The record is created with the same rules as the normal create endpoint. |

There is no column for an image or a file. Those stay empty and can be added later by editing the record. `studentCode` is not a column. The server generates it for each created student. Import does not move a student who already exists, and it does not accept or reject a transfer.

Response `data`:

```json
{
  "created": 2,
  "failed": [
    {
      "row": 3,
      "errors": [{ "field": "zoneId", "message": "Zone not found" }]
    }
  ]
}
```

`row` is the position in `rows`, starting at 1.

#### Organization columns (`/api/organization`)

| **Import** | **Required columns** | **Optional columns** |
|---|---|---|
| POST /students/import | name, grade, classroom, zoneId, parentNum |  |
| POST /drivers/import | name, phone, password, nationalId, licenseExpiryDate |  |
| POST /coordinators/import | name, phone, password, nationalId |  |
| POST /vehicles/import | busNum, plateNum, maxSeats, licenseExpiryDate, vehicleTypeId |  |
| POST /pickup-points/import | pickupPointName, address, lat, lng, zoneId | pickupPointNameAr, addressAr |
| POST /admins/import | name, email, password, roleId |  |

Dates use `YYYY-MM-DD`. `lat` and `lng` are numbers.

#### Super-admin columns (`/api/superadmin`)

| **Import** | **Required columns** | **Optional columns** |
|---|---|---|
| POST /country/import | name, nameAr |  |
| POST /city/import | name, nameAr, countryId |  |
| POST /organization/type/import | name, nameAr |  |
| POST /vehicle/type/import | name, nameAr, capacity, status |  |
| POST /organization/import | name, nameAr, email, phone, address, addressAr, password, cityId, countryId, orgTypeId, planId, orgCollectCash, status | cuttingDate, dueDuration, collectDate |
| POST /admin/import | name, email, password, roleId |  |

`status` is `active` or `inActive`. `orgCollectCash` is `true` or `false`.

#### Not available as import

Trips, routes, zones, roles, plans, parent plans, payment methods, financial departments, categories, and products. Those screens stay manual.

### 16. Parent alternative phone

`POST /signup` gains an optional `alternativePhone`.

```json
{
  "name": "Hassan",
  "phone": "+201222222222",
  "alternativePhone": "+201233333333",
  "password": "123456"
}
```

`phone` is still the only login. `POST /login` accepts `phone` and `password` only. `alternativePhone` is not accepted there, and it is not looked up.

`alternativePhone` is optional. Omit it or send `null` when there is none. It does not have to be unique. It cannot be the same value as `phone` (**400**).

`GET /profile` and `PUT /profile` include `alternativePhone`. The parent can change it later. Changing it does not change the login phone. The login phone remains the `phone` field.

Signup does not link a child. Linking is only POST /children, after the parent is inside the app. Each item is studentCode plus a required studentImage. That photo is what POST /pay/scan returns. POST /pay charges only after the department confirms that photo. POST /pay/reject does not charge, and it alerts the parent that someone other than their child used the bracelet.

### 17. Daily purchase limit

A parent can set how much one child may spend per day. This needs an active subscription with `includesFinancial`, and the child must be linked to that parent.

#### PUT `/purchase-limits`

`{ "studentId": "s1", "dailyLimit": 50 }`

`dailyLimit` is a number greater than 0, or `null` to remove the limit. The response is the object below.

#### GET `/purchase-limits`

Query: `studentId`, required.

```json
{
  "studentId": "s1",
  "dailyLimit": 50,
  "spentToday": 20,
  "remaining": 30
}
```

`spentToday` is the sum of successful bracelet purchases for that student on the current calendar day in `Africa/Cairo`. `remaining` is `dailyLimit - spentToday`. When `dailyLimit` is `null`, there is no cap, `spentToday` is still returned, and `remaining` is `null`.

`POST /pay` rejects the whole sale with **400** and message `Daily limit exceeded` when `dailyLimit` is set and `spentToday` plus the sale total is greater than `dailyLimit`. The body includes:

```json
{
  "message": "Daily limit exceeded",
  "errors": [{ "field": "items", "message": "Daily limit exceeded" }],
  "data": { "dailyLimit": 50, "spentToday": 40, "remaining": 10 }
}
```

The sale is not charged and the department balance does not increase. A rejected purchase is still stored, with status rejected and rejectReason Daily limit exceeded, so it appears in the parent purchase history. The same stored rejection applies when the reason is Purchase blocked or Insufficient balance. The next calendar day in Africa/Cairo starts a new spentToday at 0. The limit itself stays until the parent changes it.

### 18. Invoice note

`POST /organization/generate-invoice/{orgId}` still takes `startDate` and `endDate` as query params. It now also accepts a JSON body:

`{ "note": "Paid in two transfers." }`

`note` is optional. Omit it or send `null` for no note. The maximum length is 1000 characters.

The invoice object in section 1.10, and the organization `GET /invoice` response, include `note` as a string or `null`. The organization cannot edit it.

#### Organization logo on the home screens

There is no branding endpoint. The logo already saved on the organization is returned with the data each home screen already loads.

The object is id, name, nameAr, and logo. logo is a URL, or null when the organization has no logo. The apps do not upload a second logo.

GET /home adds organization on each child. A parent with children in different schools gets each school's own logo. GET /children adds the same organization object. When the child is not in a school, organization is null.

GET /profile on the driver app adds organization with id, name, nameAr, and logo. The driver has one organization.

On the financial department app, the login user and GET /profile add logo inside the organization object they already return. The department has one organization.

### Decisions added in v1.6

1. **Import.** The user downloads the Excel template first, fills it, and the screen sends JSON rows only when the headers match that template. Trips are not imported.
2. **Alternative phone.** It is optional, it is for contact only, and login stays on the main phone.
3. **Daily limit.** A parent can cap one child’s spending per Cairo calendar day. A sale that would pass the cap is refused in full.
4. **Invoice note.** The super admin can store a note when generating an invoice. The school can read it.
5. **Branding.** No branding endpoint. Parent home and the child list include the child's organization logo. Driver profile and department profile include their organization's logo.

## KIDSERO API CONTRACT (v1.7)

Version 1.7 adds Aboneh, a private bus subscription. It is a different organization type from a school. A student may belong to one school and, at the same time, have an active Aboneh subscription. That is the only change to the one-school rule. A student still cannot belong to two schools.

The organization type with `code` `aboneh` is built in. It cannot be renamed or deleted.

Independent Aboneh driver signup is not in this version. It will be specified later. This version does define how that driver is treated once the account exists: the driver is not an organization, and an Aboneh organization is the manager of its own drivers only.

### 19. Super admin: Aboneh organizations

Base path: `/api/superadmin`

#### CRUD `/aboneh`

Creating an Aboneh organization uses the same identity fields as a school. It does not take a plan, and it does not take `cuttingDate`, `dueDuration`, `collectDate`, or `orgCollectCash`.

The income model is chosen at create and can be changed with PUT.

| **billingModel** | **Required fields** | **Meaning** |
|---|---|---|
| fixed | fixedPeriod (monthly or annual), fixedAmount (number greater than 0) | The Aboneh organization pays that amount every month or every year. |
| percentage | percentage (number greater than 0 and at most 100) | Kidsero takes this percent of every accepted student payment for this Aboneh. |

`fixedPeriod` and `fixedAmount` are `null` when the model is `percentage`. `percentage` is `null` when the model is `fixed`. Sending the fields of the other model returns **400**. Sending `planId` returns **400**.

```json
{
  "name": "City Ride",
  "nameAr": "سيتي رايد",
  "email": "city@aboneh.com",
  "phone": "+201000000010",
  "address": "12 Street",
  "addressAr": "12 شارع",
  "password": "123456",
  "cityId": "c1",
  "countryId": "ctr1",
  "status": "active",
  "billingModel": "percentage",
  "percentage": 10,
  "logo": null
}
```

Response adds `id`, `orgTypeCode` = `aboneh`, and `logo` as a URL or `null`. `planId` is `null`. Password is never returned.

| **Method** | **Path** | **Behavior** |
|---|---|---|
| GET | /aboneh | Paginated. Query: page, limit, search, status, billingModel |
| GET | /aboneh/{id} | One Aboneh organization. **404** if the id is a school. |
| POST | /aboneh | Create. HTTP 201 |
| PUT | /aboneh/{id} | Update. password is optional. Billing fields follow the table above. |
| DELETE | /aboneh/{id} | **409** if it still has drivers, vehicles, or an accepted student subscription. |

`GET /organization` does not include Aboneh organizations. Schools stay on `/organization`. `GET /plan/select` is not used on the Aboneh screen.

On an accepted student subscription, the student payment amount is the trip `price`. When `billingModel` is `percentage`, the platform fee is `price * percentage / 100`. When it is `fixed`, the fee does not change per student. The fixed amount and period are the fields on the organization.

### 20. Aboneh organization dashboard

Base path: `/api/organization`, only when the logged-in organization has `orgTypeCode` `aboneh`. A school token that calls an Aboneh-only path receives **403**. An Aboneh token that calls a forbidden school path receives **403**.

These are the same as a school, with no new fields: login, profile, admins, roles, role permissions, drivers, coordinators, vehicles, vehicle types list, zones, pickup points, and routes.

#### Students

The Aboneh dashboard cannot create, import, edit, or delete students, and it cannot send a school transfer.

| **Method** | **Path** | **Result** |
|---|---|---|
| GET | /students | Students with an accepted subscription to this Aboneh. Same list filters as a school. |
| GET | /students/{id} | One of those students. |
| POST, PUT, DELETE | /students and /students/import and /students/add-existing | **403** |
| GET, DELETE | /student-transfers | **403** |

#### Trips

Trip create and update are the same as a school, with two differences:

- `coordinatorId` is optional. Send `null` when this trip has no coordinator.
- `price` is required. It is a number greater than 0. It is the student payment used for the percentage fee.

`coordinatorId` stays required for a school trip. A school trip does not take `price`.

#### Subscription requests

A parent request to join one of this Aboneh's trips arrives here. The drivers do not accept or reject it. Only the organization does.

#### GET `/subscription-requests`

Query: `page`, `limit`, `status` (`pending`, `accepted`, `rejected`).

```json
{
  "id": "sr1",
  "status": "pending",
  "student": { "id": "s1", "name": "Ahmed", "studentCode": "STU-0001" },
  "parent": { "id": "pr1", "name": "Hassan", "phone": "+201222222222" },
  "trip": {
    "id": "t1",
    "rideName": "Morning Route 1",
    "rideNameAr": "رحلة الصباح 1",
    "price": 500
  },
  "driver": { "id": "d1", "name": "Omar" },
  "vehicle": { "id": "v1", "busNum": "12", "maxSeats": 14, "availableSeats": 3 },
  "createdAt": "2026-12-14T09:00:00Z",
  "decidedAt": null,
  "rejectReason": null
}
```

#### POST `/subscription-requests/{id}/accept`

No body. Status becomes `accepted`. The student is added to that trip and appears in `GET /students`. `availableSeats` decreases by 1. **409** if the trip has no seats left or the request is not `pending`.

If this organization uses `percentage`, the platform fee for this payment is recorded as `price * percentage / 100`.

#### POST `/subscription-requests/{id}/reject`

`{ "reason": "This route is full" }`

`reason` is required. Status becomes `rejected`. The student is not added.

#### Driver wallets

The organization holds the money. A driver does not move money. The organization adds that driver's revenue to the driver's wallet.

#### GET `/drivers/{id}/wallet`

`{ "driverId": "d1", "balance": 0 }`

The driver must belong to this Aboneh. **404** otherwise.

#### POST `/drivers/{id}/wallet`

`{ "amount": 200, "note": "Week revenue" }`

`amount` is greater than 0. The balance increases by that amount. Response is the wallet object plus `note` and `createdAt`. This is not a payout to Kidsero. Kidsero's share stays the fixed fee or the percentage fee in section 19.

### 21. Parent: choose an Aboneh trip

#### GET `/aboneh` on `/api/parents`

Drivers who have at least one trip. A driver with no trip is not returned, and that Aboneh does not appear.

`availableSeats` is `maxSeats` minus the accepted subscriptions on that trip.

```json
{
  "driver": {
    "id": "d1",
    "name": "Omar",
    "phone": "+201000000099",
    "image": null,
    "kind": "organization"
  },
  "organization": { "id": "ab1", "name": "City Ride", "nameAr": "سيتي رايد" },
  "vehicle": {
    "id": "v1",
    "busNum": "12",
    "plateNum": "ABC123",
    "maxSeats": 14,
    "availableSeats": 3
  },
  "trips": [
    {
      "id": "t1",
      "rideName": "Morning Route 1",
      "rideNameAr": "رحلة الصباح 1",
      "rideType": "morning",
      "startTime": "07:00",
      "routeName": "Route 1",
      "routeNameAr": "الخط 1",
      "price": 500,
      "availableSeats": 3
    }
  ]
}
```

`kind` is `organization` or `independent`. For `independent`, `organization` is `null`.

#### POST `/aboneh-subscriptions`

`{ "studentId": "s1", "tripId": "t1" }`

The student must be linked to this parent. The trip must be one returned by `GET /aboneh`.

The request is sent to the Aboneh organization that owns the driver. It is not sent to the driver. For an independent driver, the request is sent to that driver, because there is no organization manager.

Response is the subscription request object with `status` `pending`. HTTP 201.

**409** if this student already has a `pending` or `accepted` subscription for this trip. **409** if `availableSeats` is 0.

#### GET `/aboneh-subscriptions`

Subscriptions for this parent's children. Query: `studentId`, `status`.

### 22. Parent: offer a ride

This is a request the parent writes. It goes to every Aboneh organization and every independent Aboneh driver. It is not a request to join an existing trip.

#### POST `/ride-offers`

```json
{
  "studentId": "s1",
  "pickup": { "address": "12 Street, Nasr City", "lat": 30.0561, "lng": 31.3301 },
  "destination": { "address": "Future School", "lat": 30.07, "lng": 31.34 },
  "suggestedPrice": 80,
  "date": "2026-12-20",
  "time": "07:15"
}
```

| **Key** | **Type** | **Required** |
|---|---|---|
| studentId | string | yes, a linked child |
| pickup.address | string | yes |
| pickup.lat, pickup.lng | number | yes |
| destination.address | string | yes |
| destination.lat, destination.lng | number | yes |
| suggestedPrice | number greater than 0 | yes |
| date | date | yes |
| time | HH:mm | yes |

Response HTTP 201 with `status` `open` and `id`.

#### Replies

An Aboneh organization replies with `POST /ride-offers/{id}/replies` on `/api/organization`.

`{ "price": 90, "driverId": "d1", "vehicleId": "v1", "note": "Door to school" }`

`price` is greater than 0. `driverId` and `vehicleId` must belong to this Aboneh. `note` is optional.

An independent driver replies on `/api/aboneh-drivers` with the same path. `driverId` is omitted. `vehicleId` must belong to that driver.

One organization, and one independent driver, may reply once. A second reply returns **409**. A reply to a closed offer returns **409**.

#### GET `/ride-offers/{id}` on `/api/parents`

Returns the offer plus `replies`:

```json
{
  "id": "ro1",
  "status": "open",
  "suggestedPrice": 80,
  "replies": [
    {
      "id": "rp1",
      "price": 90,
      "note": "Door to school",
      "from": "organization",
      "organization": { "id": "ab1", "name": "City Ride", "nameAr": "سيتي رايد" },
      "driver": { "id": "d1", "name": "Omar" },
      "vehicle": { "id": "v1", "busNum": "12", "maxSeats": 14 }
    }
  ]
}
```

For an independent reply, `from` is `independent`, `organization` is `null`, and `driver` is that driver.

#### POST `/ride-offers/{id}/replies/{replyId}/accept`

The parent accepts one reply. The offer status becomes `accepted`. Every other reply is `declined`. The accepted reply creates an accepted Aboneh subscription for that student, driver, and vehicle at the reply `price`.

#### POST `/ride-offers/{id}/replies/{replyId}/reject`

No body. That reply becomes `rejected`. The offer stays `open` until the parent accepts one reply or the offer date has passed.

### 23. School trip while the child is on Aboneh

A school may add a student who also has an accepted Aboneh subscription. The school request does not remove the Aboneh by itself.

Those students are saved on the trip as `pendingParent`. They do not count as seated until the parent accepts. The parent receives a notification `schoolBusRequest`.

#### GET `/school-bus-requests` on `/api/parents`

```json
{
  "id": "sb1",
  "status": "pending",
  "student": { "id": "s1", "name": "Ahmed" },
  "organization": { "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل" },
  "trip": { "id": "t9", "rideName": "Morning Route 1", "rideNameAr": "رحلة الصباح 1", "date": "2026-12-20" }
}
```

The school name is included for the parent. The school never receives the Aboneh name.

#### POST `/school-bus-requests/{id}/accept`

The student becomes a normal student on that school trip. The accepted Aboneh subscription for that student is canceled. The Aboneh seat is freed.

#### POST `/school-bus-requests/{id}/reject`

The student is removed from the school trip. The Aboneh subscription stays.

The school sees only this reason, including on the trip and on any notification to the school:

`{ "studentId": "s1", "status": "removed", "reason": "The parent removed the student" }`

No school response, list, or notification may contain a field that this student has an Aboneh subscription. The Aboneh organization is not told about this school request.

If the student has no accepted Aboneh subscription, adding the student to a school trip does not create this request.

### 24. Independent Aboneh driver

Base path reserved: `/api/aboneh-drivers`

This person is not an organization and is not a driver row inside an Aboneh organization. The Aboneh manager does not see this driver, does not assign this driver's trips, and does not add revenue to this driver's wallet.

Signup is not specified in this version.

What is specified:

- The driver appears in `GET /api/parents/aboneh` only when the driver has a trip, with the same vehicle, capacity, available seats, and trip fields.
- A parent choosing that trip sends the subscription request to this driver, not to an organization.
- Ride offers in section 22 are delivered to this driver, and the driver replies as specified there.

### Decisions added in v1.7

1. **Aboneh is not a school.** No plan, no cutting date, no due duration, no collect date. Income is either a fixed monthly or annual amount, or a percentage of each accepted student payment.
2. **Aboneh dashboard.** Same staff, drivers, coordinators, vehicles, zones, pickup points, and routes. No student create and no school transfer. The trip coordinator is optional. The trip has a price.
3. **Subscriptions.** The parent requests a trip. The Aboneh organization accepts or rejects. Drivers of that organization do not decide. The organization adds driver revenue to the driver wallet.
4. **Listing.** A driver with no trip is hidden. The list shows the vehicle, its seat count, the seats still open, and the trips.
5. **Ride offer.** The parent sends a student, pickup, destination, suggested price, date, and time. Organizations and independent drivers reply. The parent accepts or rejects a reply.
6. **Two places at once.** A student may be in one school and on one Aboneh. If the school then puts that student on a trip, the parent decides. Accept moves the student onto the school trip and cancels the Aboneh. Reject removes the student from the school trip. The school only sees that the parent removed the student.
7. **Independent driver.** Not an organization. Signup is later. Listing, subscription requests, and ride-offer replies are in this version.
