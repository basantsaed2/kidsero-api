This contract is final. All decisions taken in the meeting are listed at the end.

## 0. Global Conventions

### 0.1 Base URLs

| **App**                        | **Base path**                          |
|--------------------------------|----------------------------------------|
| Super Admin panel              | /api/superadmin\`/api/superadmin\`     |
| Organization (Org Admin) panel | /api/organization\`/api/organization\` |
| Driver/Coordinator mobile app  | /api/drivers\`/api/drivers\`           |
| Parent mobile app              | /api/parents\`/api/parents\`           |

All endpoint paths below are relative to the base path of their section.

### 0.2 Headers

| **Header**                     | **Value**                            | **When**                                                                                      |
|--------------------------------|--------------------------------------|-----------------------------------------------------------------------------------------------|
| Content-Type\`Content-Type\`   | application/json\`application/json\` | **All**\*\*All\*\* requests, including creates/updates that contain images or files (see 0.6) |
| Authorization\`Authorization\` | Bearer \<token\>\`Bearer \<token\>\` | All endpoints except /loginAll endpoints except \`/login\`                                    |

> *Images and documents are **never**Images and documents are \*\*never\*\* sent as multipart/form-dataImages and documents are \*\*never\*\* sent as \`multipart/form-data\`. They are embedded in the JSON body as **Base64**Images and documents are \*\*never\*\* sent as \`multipart/form-data\`. They are embedded in the JSON body as \*\*Base64\*\* (section 0.6).*

### 0.3 Response envelope

Every response uses this shape.

> {  
> "message": "success",  
> "data": {}  
> }

- data\`data\` is an **object**\`data\` is an \*\*object\*\* for single resources, and an **array**\`data\` is an \*\*object\*\* for single resources, and an \*\*array\*\* for lists (see 0.4 for the paginated form).

- For POST, PUT and DELETE, dataFor POST, PUT and DELETE, \`data\` is the created or updated resource. For DELETE it is {}For POST, PUT and DELETE, \`data\` is the created or updated resource. For DELETE it is \`{}\`.

- Responses use camelCaseResponses use \`camelCase\` keys, ISO-8601Responses use \`camelCase\` keys, \`ISO-8601\` dates (2026-11-26Responses use \`camelCase\` keys, \`ISO-8601\` dates (\`2026-11-26\` for dates, 2026-11-26T14:30:00ZResponses use \`camelCase\` keys, \`ISO-8601\` dates (\`2026-11-26\` for dates, \`2026-11-26T14:30:00Z\` for date-times), and HH:mmResponses use \`camelCase\` keys, \`ISO-8601\` dates (\`2026-11-26\` for dates, \`2026-11-26T14:30:00Z\` for date-times), and \`HH:mm\` for times.

### 0.4 Standard CRUD pattern

Each resource /xEach resource \`/x\` follows the same pattern unless stated otherwise.

| **Method** | **Path**           | **Purpose**                                              | **Response dataResponse \`data\`**                                                               |
|------------|--------------------|----------------------------------------------------------|--------------------------------------------------------------------------------------------------|
| GET        | /x\`/x\`           | List (paginated)                                         | { "items": \[Resource\], "pagination": {...} }\`{ "items": \[Resource\], "pagination": {...} }\` |
| GET        | /x/{id}\`/x/{id}\` | Get one                                                  | Resource\`Resource\`                                                                             |
| POST       | /x\`/x\`           | Create                                                   | Resource\`Resource\` (HTTP 201)                                                                  |
| PUT        | /x/{id}\`/x/{id}\` | Update (full or partial; send only the fields to change) | Resource\`Resource\`                                                                             |
| DELETE     | /x/{id}\`/x/{id}\` | Delete                                                   | {}\`{}\`                                                                                         |

List query params: pageList query params: \`page\` (default 1), limitList query params: \`page\` (default 1), \`limit\` (default 20, max 100), searchList query params: \`page\` (default 1), \`limit\` (default 20, max 100), \`search\` (optional text), plus the filters listed per endpoint.

Pagination object:

> { "page": 1, "limit": 20, "total": 134, "totalPages": 7 }
>
> *PUT and DELETE always use /x/{id}PUT and DELETE always use \`/x/{id}\`. {id}PUT and DELETE always use \`/x/{id}\`. \`{id}\` is a string (UUID or ObjectId, backend's choice).*

### 0.5 Error format

> {  
> "message": "Validation failed",  
> "errors": \[{ "field": "email", "message": "Email is invalid" }\]  
> }

| **HTTP**  | **Meaning**                                                                                |
|-----------|--------------------------------------------------------------------------------------------|
| 200 / 201 | OK / Created                                                                               |
| 400       | Validation error or bad request                                                            |
| 401       | Missing, invalid or expired token                                                          |
| 403       | Authenticated, but no permission for this action                                           |
| 404       | Resource not found                                                                         |
| 409       | Conflict (duplicate email, phone, plate, and so on; or deleting a resource that is in use) |
| 500       | Server error                                                                               |

### 0.6 Images and file uploads (Base64 in → URL out)

All creates and updates use **\`Content-Type: application/json\`**All creates and updates use \*\*\`Content-Type: application/json\`\*\*. Any image or document field is sent as a **Base64 object**All creates and updates use \*\*\`Content-Type: application/json\`\*\*. Any image or document field is sent as a \*\*Base64 object\*\* inside that JSON. Any **GET**All creates and updates use \*\*\`Content-Type: application/json\`\*\*. Any image or document field is sent as a \*\*Base64 object\*\* inside that JSON. Any \*\*GET\*\* (list, detail, login, profile, and so on) returns a **public HTTPS URL**All creates and updates use \*\*\`Content-Type: application/json\`\*\*. Any image or document field is sent as a \*\*Base64 object\*\* inside that JSON. Any \*\*GET\*\* (list, detail, login, profile, and so on) returns a \*\*public HTTPS URL\*\* string the client loads over the network (browser \<img src\>All creates and updates use \*\*\`Content-Type: application/json\`\*\*. Any image or document field is sent as a \*\*Base64 object\*\* inside that JSON. Any \*\*GET\*\* (list, detail, login, profile, and so on) returns a \*\*public HTTPS URL\*\* string the client loads over the network (browser \`\<img src\>\`, mobile image loader, PDF viewer, and so on).

#### Summary

| **Direction**                                           | **Format**                                                   | **Type in contract**                                       |
|---------------------------------------------------------|--------------------------------------------------------------|------------------------------------------------------------|
| **POST / PUT**\*\*POST / PUT\*\* (upload, replace file) | Base64 inside JSON                                           | FileUpload\`FileUpload\` object                            |
| **GET**\*\*GET\*\* (read resource)                      | Network URL                                                  | string\`string\` (URL) or null\`string\` (URL) or \`null\` |
| **PUT**\*\*PUT\*\* (keep existing file)                 | Omit the field, or send nullOmit the field, or send \`null\` | not applicable                                             |

#### \`FileUpload\` object (request only)

Used on **POST**Used on \*\*POST\*\* and **PUT**Used on \*\*POST\*\* and \*\*PUT\*\* for every field listed below. Never returned in responses.

| **Key**              | **Type** | **Required** | **Description**                                                                                                                                                                                                          |
|----------------------|----------|--------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| fileName\`fileName\` | string   | yes          | Original name, including extension (e.g. license.jpgOriginal name, including extension (e.g. \`license.jpg\`)                                                                                                            |
| mimeType\`mimeType\` | string   | yes          | IANA MIME type (e.g. image/jpegIANA MIME type (e.g. \`image/jpeg\`, image/pngIANA MIME type (e.g. \`image/jpeg\`, \`image/png\`, application/pdfIANA MIME type (e.g. \`image/jpeg\`, \`image/png\`, \`application/pdf\`) |
| base64\`base64\`     | string   | yes          | Raw Base64 **without**Raw Base64 \*\*without\*\* the data:image/jpeg;base64,Raw Base64 \*\*without\*\* the \`data:image/jpeg;base64,\` prefix                                                                            |

Example (field name licenseImageExample (field name \`licenseImage\` on a vehicle):

> {  
> "busNum": "12",  
> "plateNum": "ABC123",  
> "maxSeats": 30,  
> "licenseExpiryDate": "2027-01-15",  
> "vehicleTypeId": "vt1",  
> "licenseImage": {  
> "fileName": "license.jpg",  
> "mimeType": "image/jpeg",  
> "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="  
> },  
> "busImage": {  
> "fileName": "bus-front.png",  
> "mimeType": "image/png",  
> "base64": "iVBORw0KGgoAAAANSUhEUg..."  
> }  
> }

#### File URL string (response only)

On every **GET**On every \*\*GET\*\*, and on the dataOn every \*\*GET\*\*, and on the \`data\` object after **POST**On every \*\*GET\*\*, and on the \`data\` object after \*\*POST\*\* / **PUT**On every \*\*GET\*\*, and on the \`data\` object after \*\*POST\*\* / \*\*PUT\*\*, each file field is a **full absolute URL**On every \*\*GET\*\*, and on the \`data\` object after \*\*POST\*\* / \*\*PUT\*\*, each file field is a \*\*full absolute URL\*\* to the stored file:

> {  
> "id": "v1",  
> "busNum": "12",  
> "licenseImage": "https://cdn.kidsero.com/storage/vehicles/v1/license.jpg",  
> "busImage": "https://cdn.kidsero.com/storage/vehicles/v1/bus-front.png"  
> }

| **Response value**             | **Meaning**                                                                             |
|--------------------------------|-----------------------------------------------------------------------------------------|
| "https://..."\`"https://..."\` | File exists; client fetches it with a normal HTTP GET (URLs are public, no auth needed) |
| null\`null\`                   | Optional field and no file was uploaded                                                 |

The API **never**The API \*\*never\*\* returns Base64 in responses.

#### Validation rules

| **Rule**                                 | **Value**                                                                                                               |
|------------------------------------------|-------------------------------------------------------------------------------------------------------------------------|
| Allowed image types                      | image/jpeg\`image/jpeg\`, image/jpg\`image/jpeg\`, \`image/jpg\`, image/png\`image/jpeg\`, \`image/jpg\`, \`image/png\` |
| Allowed document types (if needed later) | application/pdf\`application/pdf\`                                                                                      |
| Max decoded file size                    | **5 MB**\*\*5 MB\*\* per field                                                                                          |
| Max Base64 string length                 | ~6.9 MB characters (≈ 5 MB binary)                                                                                      |

Invalid mimeTypeInvalid \`mimeType\`, corrupt Base64, or oversize payload → **400**Invalid \`mimeType\`, corrupt Base64, or oversize payload → \*\*400\*\* with errors\[\].fieldInvalid \`mimeType\`, corrupt Base64, or oversize payload → \*\*400\*\* with \`errors\[\].field\` set to the field name (e.g. licenseImageInvalid \`mimeType\`, corrupt Base64, or oversize payload → \*\*400\*\* with \`errors\[\].field\` set to the field name (e.g. \`licenseImage\`).

#### Create vs update behavior

| **Action**                        | **Optional file field (e.g. busImageOptional file field (e.g. \`busImage\`)**                                                                                                                                                                                          | **Required file field (e.g. licenseImageRequired file field (e.g. \`licenseImage\` on create)**   |
|-----------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------|
| **POST**\*\*POST\*\* create       | Omit or send FileUploadOmit or send \`FileUpload\`                                                                                                                                                                                                                     | Must send FileUploadMust send \`FileUpload\`                                                      |
| **PUT**\*\*PUT\*\* update         | Omit or nullOmit or \`null\` = **keep**Omit or \`null\` = \*\*keep\*\* current file; send FileUploadOmit or \`null\` = \*\*keep\*\* current file; send \`FileUpload\` = **replace**Omit or \`null\` = \*\*keep\*\* current file; send \`FileUpload\` = \*\*replace\*\* | Must send FileUploadMust send \`FileUpload\` if replacing; on create rules apply for first upload |
| **DELETE**\*\*DELETE\*\* resource | —                                                                                                                                                                                                                                                                      | Stored files removed with the record                                                              |

#### All file fields in this API

Fields marked **(req)**Fields marked \*\*(req)\*\* are required on **POST**Fields marked \*\*(req)\*\* are required on \*\*POST\*\* create. On **PUT**Fields marked \*\*(req)\*\* are required on \*\*POST\*\* create. On \*\*PUT\*\*, required fields follow the table above.

| **Section**  | **Endpoint / resource**           | **Field**                          | **Required on create** |
|--------------|-----------------------------------|------------------------------------|------------------------|
| Super Admin  | Organization                      | logo\`logo\`                       | no                     |
| Organization | Vehicle                           | licenseImage\`licenseImage\`       | yes                    |
| Organization | Vehicle                           | busImage\`busImage\`               | no                     |
| Organization | Driver                            | licenseImage\`licenseImage\`       | yes                    |
| Organization | Driver                            | driverImage\`driverImage\`         | no                     |
| Organization | Driver                            | nationalIdImage\`nationalIdImage\` | no                     |
| Organization | Coordinator                       | driverImage\`driverImage\`         | no                     |
| Organization | Coordinator                       | nationalIdImage\`nationalIdImage\` | no                     |
| Organization | Student                           | studentImage\`studentImage\`       | no                     |
| Driver app   | Profile (imageProfile (\`image\`) | image\`image\`                     | no                     |

Coordinators use the same driverImageCoordinators use the same \`driverImage\` key name as drivers (profile photo), not a separate coordinatorImageCoordinators use the same \`driverImage\` key name as drivers (profile photo), not a separate \`coordinatorImage\` key.

#### Client implementation notes

- **Web:**\*\*Web:\*\* read File\*\*Web:\*\* read \`File\` / \<input type="file"\>\*\*Web:\*\* read \`File\` / \`\<input type="file"\>\` → ArrayBuffer\*\*Web:\*\* read \`File\` / \`\<input type="file"\>\` → \`ArrayBuffer\` → Base64 → build FileUpload\*\*Web:\*\* read \`File\` / \`\<input type="file"\>\` → \`ArrayBuffer\` → Base64 → build \`FileUpload\` → JSON POST\*\*Web:\*\* read \`File\` / \`\<input type="file"\>\` → \`ArrayBuffer\` → Base64 → build \`FileUpload\` → JSON \`POST\`/PUT\*\*Web:\*\* read \`File\` / \`\<input type="file"\>\` → \`ArrayBuffer\` → Base64 → build \`FileUpload\` → JSON \`POST\`/\`PUT\`.

- **Mobile:**\*\*Mobile:\*\* read image from camera or gallery → encode Base64 → same JSON body.

- **Display:**\*\*Display:\*\* use the URL from GET responses directly; do not cache Base64 from old requests after a successful upload.

### 0.7 Enums

| **Enum**                                         | **Values**                                                                                                                                                                                                           |
|--------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| status\`status\` (organization, vehicle type)    | active\`active\`, inActive\`active\`, \`inActive\`                                                                                                                                                                   |
| rideType\`rideType\`                             | morning\`morning\`, afternoon\`morning\`, \`afternoon\`                                                                                                                                                              |
| frequency\`frequency\`                           | once\`once\`, repeat\`once\`, \`repeat\`                                                                                                                                                                             |
| repeatType\`repeatType\`                         | limited\`limited\`, unlimited\`limited\`, \`unlimited\`                                                                                                                                                              |
| tripStatus\`tripStatus\`                         | notStarted\`notStarted\`, inProgress\`notStarted\`, \`inProgress\`, finished\`notStarted\`, \`inProgress\`, \`finished\`, canceled\`notStarted\`, \`inProgress\`, \`finished\`, \`canceled\` (see the trips section) |
| pickupPointStatus\`pickupPointStatus\`           | pending\`pending\`, approaching\`pending\`, \`approaching\`, arrived\`pending\`, \`approaching\`, \`arrived\`, completed\`pending\`, \`approaching\`, \`arrived\`, \`completed\` (see 2.15 and 3.5)                  |
| alertType\`alertType\` (organization and driver) | approaching\`approaching\` (one stop away), arrived\`approaching\` (one stop away), \`arrived\` (bus is at the pickup point)                                                                                         |
| alertType\`alertType\` (parent)                  | driverComing\`driverComing\`, arrived\`driverComing\`, \`arrived\`, stopUpdated\`driverComing\`, \`arrived\`, \`stopUpdated\` (see 4.7)                                                                              |
| paidStatus\`paidStatus\` (invoice)               | paid\`paid\`, unpaid\`paid\`, \`unpaid\`                                                                                                                                                                             |
| zoneType\`zoneType\`                             | circle\`circle\`, polygon\`circle\`, \`polygon\`                                                                                                                                                                     |

### 0.8 Permissions model

The login response contains permissionsThe login response contains \`permissions\`: an array of { "name": string, "actions": string\[\] }The login response contains \`permissions\`: an array of \`{ "name": string, "actions": string\[\] }\`.

- For a **super admin**For a \*\*super admin\*\*, permissionsFor a \*\*super admin\*\*, \`permissions\` is an empty array and all actions are allowed.

- Actions are strings such as viewActions are strings such as \`view\`, createActions are strings such as \`view\`, \`create\`, updateActions are strings such as \`view\`, \`create\`, \`update\`, deleteActions are strings such as \`view\`, \`create\`, \`update\`, \`delete\`. The /role/permissionsActions are strings such as \`view\`, \`create\`, \`update\`, \`delete\`. The \`/role/permissions\` endpoint returns the full list of what can be assigned.

> "permissions": \[  
> { "name": "vehicles", "actions": \["view", "create"\] }  
> \]

### 0.9 Arabic / English names (\`xxxAr\` keys)

Every **display name**Every \*\*display name\*\* that users see in the apps comes in two languages: the main key (English) and the same key with an ArEvery \*\*display name\*\* that users see in the apps comes in two languages: the main key (English) and the same key with an \`Ar\` suffix (Arabic).

| **English key**              | **Arabic key**                   |
|------------------------------|----------------------------------|
| name\`name\`                 | nameAr\`nameAr\`                 |
| address\`address\`           | addressAr\`addressAr\`           |
| cityName\`cityName\`         | cityNameAr\`cityNameAr\`         |
| routeName\`routeName\`       | routeNameAr\`routeNameAr\`       |
| features\`features\` (array) | featuresAr\`featuresAr\` (array) |

Rules:

- **Request:**\*\*Request:\*\* the English key and the Arabic key are both sent in the same body. The Arabic key is **required**\*\*Request:\*\* the English key and the Arabic key are both sent in the same body. The Arabic key is \*\*required\*\* when the Super Admin enters the data (country, city, organization, organization type, vehicle type, plan, super-admin role, zone). It is **optional**\*\*Request:\*\* the English key and the Arabic key are both sent in the same body. The Arabic key is \*\*required\*\* when the Super Admin enters the data (country, city, organization, organization type, vehicle type, plan, super-admin role, zone). It is \*\*optional\*\* when an organization enters the data (pickup point, route, trip, organization role).

- **Response:**\*\*Response:\*\* both keys are **always**\*\*Response:\*\* both keys are \*\*always\*\* returned. An optional Arabic value that was not entered is null\*\*Response:\*\* both keys are \*\*always\*\* returned. An optional Arabic value that was not entered is \`null\`. Clients show the Arabic key when the app language is Arabic and fall back to the English key if the Arabic value is null\*\*Response:\*\* both keys are \*\*always\*\* returned. An optional Arabic value that was not entered is \`null\`. Clients show the Arabic key when the app language is Arabic and fall back to the English key if the Arabic value is \`null\`.

- **Joined names**\*\*Joined names\*\* follow the same pattern. Every xxxName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example countryName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, orgTypeName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, \`orgTypeName\`, roleName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, \`orgTypeName\`, \`roleName\`, zoneName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, \`orgTypeName\`, \`roleName\`, \`zoneName\`, vehicleTypeName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, \`orgTypeName\`, \`roleName\`, \`zoneName\`, \`vehicleTypeName\`, orgName\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, \`orgTypeName\`, \`roleName\`, \`zoneName\`, \`vehicleTypeName\`, \`orgName\`) also has an xxxNameAr\*\*Joined names\*\* follow the same pattern. Every \`xxxName\` returned alongside an id (for example \`countryName\`, \`orgTypeName\`, \`roleName\`, \`zoneName\`, \`vehicleTypeName\`, \`orgName\`) also has an \`xxxNameAr\` key. They are read-only.

- **Not translated:**\*\*Not translated:\*\* names of people (users, admins, drivers, coordinators, students), emails, phones, plate numbers, bus numbers, codes, and file names.

- Filters and searchFilters and \`search\` match both the English and the Arabic value.

# PART 1: SUPER ADMIN (\`/api/superadmin\`)

## 1.1 Auth

### POST \`/login\`

Request:

> { "email": "admin@example.com", "password": "123456" }

Response 200:

> {  
> "message": "success",  
> "data": {  
> "user": {  
> "email": "admin@example.com",  
> "username": "Admin",  
> "permissions": \[\],  
> "rolename": "Super Admin",  
> "rolenameAr": "مدير النظام"  
> },  
> "token": "eyJhbGciOi..."  
> }  
> }

The same shape is used by the organization login. Errors: 400 (validation), 401 (wrong credentials).

## 1.2 Dashboard

### GET \`/dashboard\`

Query: startDateQuery: \`startDate\` (date), endDateQuery: \`startDate\` (date), \`endDate\` (date).

> {  
> "message": "success",  
> "data": {  
> "summary": {  
> "organizationNum": 5,  
> "vehicleNum": 10,  
> "driverNum": 100,  
> "userNum": 0,  
> "cities": \[  
> { "cityId": "c1", "cityName": "Cairo", "cityNameAr": "القاهرة", "cityNameAr": "القاهرة", "organizationNum": 5 }  
> \]  
> }  
> }  
> }

## 1.3 Country: \`/country\`

Resource:

> { "id": "ctr1", "name": "Egypt", "nameAr": "مصر" }

| **Method** | **Path**                       | **Request body**                                                             | **Response dataResponse \`data\`**                                       |
|------------|--------------------------------|------------------------------------------------------------------------------|--------------------------------------------------------------------------|
| GET        | /country\`/country\`           | none                                                                         | { items: \[Country\], pagination }\`{ items: \[Country\], pagination }\` |
| GET        | /country/{id}\`/country/{id}\` | none                                                                         | Country\`Country\`                                                       |
| POST       | /country\`/country\`           | { "name": "Egypt", "nameAr": "مصر" }\`{ "name": "Egypt", "nameAr": "مصر" }\` | Country\`Country\`                                                       |
| PUT        | /country/{id}\`/country/{id}\` | { "name": "Egypt", "nameAr": "مصر" }\`{ "name": "Egypt", "nameAr": "مصر" }\` | Country\`Country\`                                                       |
| DELETE     | /country/{id}\`/country/{id}\` | none                                                                         | {}\`{}\`                                                                 |

## 1.4 City: \`/city\`

Request body (POST, PUT): { "name": "Cairo", "nameAr": "القاهرة", "countryId": "ctr1" }Request body (POST, PUT): \`{ "name": "Cairo", "nameAr": "القاهرة", "countryId": "ctr1" }\`

Resource: { "id": "c1", "name": "Cairo", "nameAr": "القاهرة", "countryName": "Egypt", "countryNameAr": "مصر" }Resource: \`{ "id": "c1", "name": "Cairo", "nameAr": "القاهرة", "countryName": "Egypt", "countryNameAr": "مصر" }\`

The response also includes countryIdThe response also includes \`countryId\`, so edit forms can pre-select the country.

Methods: GET (list, filter countryIdMethods: GET (list, filter \`countryId\`), GET /{id}Methods: GET (list, filter \`countryId\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (list, filter \`countryId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (list, filter \`countryId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 1.5 Organization type: \`/organization/type\`

Request: { "name": "School", "nameAr": "مدرسة" }Request: \`{ "name": "School", "nameAr": "مدرسة" }\`. Resource: { "id": "t1", "name": "School", "nameAr": "مدرسة" }Request: \`{ "name": "School", "nameAr": "مدرسة" }\`. Resource: \`{ "id": "t1", "name": "School", "nameAr": "مدرسة" }\`.

Methods: GET, GET /organization/type/{id}Methods: GET, GET \`/organization/type/{id}\`, POST, PUT /{id}Methods: GET, GET \`/organization/type/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/organization/type/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 1.6 Organization: \`/organization\`

Request body (POST, PUT; JSON — see **0.6**Request body (POST, PUT; JSON — see \*\*0.6\*\* for logoRequest body (POST, PUT; JSON — see \*\*0.6\*\* for \`logo\`):

| **Key**                          | **Type (request)**       | **Type (response)** | **Required**  | **Notes**                                            |                                    |
|----------------------------------|--------------------------|---------------------|---------------|------------------------------------------------------|------------------------------------|
| name\`name\`                     | string                   | string              | yes           | English name                                         |                                    |
| nameAr\`nameAr\`                 | string                   | string              | yes           | Arabic name                                          |                                    |
| email\`email\`                   | string                   | string              | yes           | Unique. Org admin login.                             |                                    |
| phone\`phone\`                   | string                   | string              | yes           |                                                      |                                    |
| address\`address\`               | string                   | string              | yes           | English address                                      |                                    |
| addressAr\`addressAr\`           | string                   | string              | yes           | Arabic address                                       |                                    |
| password\`password\`             | string                   | —                   | yes on create | Min 6. Write-only; never returned.                   |                                    |
| logo\`logo\`                     | FileUpload\`FileUpload\` | URL string \\       | null\`null\`  | no                                                   | Base64 on write; HTTPS URL on read |
| cityId\`cityId\`                 | string                   | string              | yes           |                                                      |                                    |
| countryId\`countryId\`           | string                   | string              | yes           |                                                      |                                    |
| orgTypeId\`orgTypeId\`           | string                   | string              | yes           |                                                      |                                    |
| orgCollectCash\`orgCollectCash\` | boolean                  | boolean             | yes           | true\`true\`: the org collects cash itself           |                                    |
| status\`status\`                 | enum                     | enum                | yes           | active\`active\` / inActive\`active\` / \`inActive\` |                                    |
| cuttingDate\`cuttingDate\`       | date or null             | same                | no            | See /settingsSee \`/settings\`                       |                                    |
| dueDuration\`dueDuration\`       | integer or null          | same                | no            | See /settingsSee \`/settings\`                       |                                    |
| collectDate\`collectDate\`       | date or null             | same                | no            | See /settingsSee \`/settings\`                       |                                    |

Response (resource): the same keys (**without**Response (resource): the same keys (\*\*without\*\* passwordResponse (resource): the same keys (\*\*without\*\* \`password\`) plus idResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns cityNameResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns \`cityName\`, cityNameArResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns \`cityName\`, \`cityNameAr\`, countryNameResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns \`cityName\`, \`cityNameAr\`, \`countryName\`, countryNameArResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns \`cityName\`, \`cityNameAr\`, \`countryName\`, \`countryNameAr\`, orgTypeNameResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns \`cityName\`, \`cityNameAr\`, \`countryName\`, \`countryNameAr\`, \`orgTypeName\` and orgTypeNameArResponse (resource): the same keys (\*\*without\*\* \`password\`) plus \`id\`. It also returns \`cityName\`, \`cityNameAr\`, \`countryName\`, \`countryNameAr\`, \`orgTypeName\` and \`orgTypeNameAr\`.

> {  
> "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل", "email": "info@future.com",  
> "phone": "+201000000000", "address": "...", "addressAr": "...", "logo": "https://.../logo.png",  
> "cityId": "c1", "cityName": "Cairo", "cityNameAr": "القاهرة",  
> "countryId": "ctr1", "countryName": "Egypt", "countryNameAr": "مصر",  
> "orgTypeId": "t1", "orgTypeName": "School", "orgTypeNameAr": "مدرسة",  
> "orgCollectCash": true, "status": "active",  
> "cuttingDate": null, "dueDuration": null, "collectDate": null  
> }

Methods: GET (filters statusMethods: GET (filters \`status\`, cityIdMethods: GET (filters \`status\`, \`cityId\`, orgTypeIdMethods: GET (filters \`status\`, \`cityId\`, \`orgTypeId\`), GET /{id}Methods: GET (filters \`status\`, \`cityId\`, \`orgTypeId\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (filters \`status\`, \`cityId\`, \`orgTypeId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (filters \`status\`, \`cityId\`, \`orgTypeId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

If cuttingDateIf \`cuttingDate\`, dueDurationIf \`cuttingDate\`, \`dueDuration\` or collectDateIf \`cuttingDate\`, \`dueDuration\` or \`collectDate\` are nullIf \`cuttingDate\`, \`dueDuration\` or \`collectDate\` are \`null\`, the global values from /settingsIf \`cuttingDate\`, \`dueDuration\` or \`collectDate\` are \`null\`, the global values from \`/settings\` apply.

## 1.7 Vehicle type: \`/vehicle/type\`

Request: { "name": "Mini bus", "nameAr": "ميني باص", "capacity": 20, "status": "active" }Request: \`{ "name": "Mini bus", "nameAr": "ميني باص", "capacity": 20, "status": "active" }\`

Resource: same keys plus idResource: same keys plus \`id\`.

Methods: GET (filter statusMethods: GET (filter \`status\`), GET /{id}Methods: GET (filter \`status\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (filter \`status\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (filter \`status\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 1.8 Plan: \`/plan\`

Request:

> {  
> "name": "Basic",  
> "nameAr": "الأساسية",  
> "pricePerStudent": 10.5,  
> "pricePerVehicle": 100,  
> "features": \["Live tracking", "Parent notifications"\],  
> "featuresAr": \["التتبع المباشر", "إشعارات أولياء الأمور"\],  
> "freeStudentLimit": 20,  
> "freeVehicleLimit": 1  
> }

Resource: same keys plus idResource: same keys plus \`id\`.

Methods: GET, GET /{id}Methods: GET, GET \`/{id}\`, POST, PUT /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 1.9 Settings: \`/settings\`

Global defaults for invoicing.

Body (and resource):

> { "cuttingDate": "2026-12-25", "dueDuration": 10, "collectDate": "2026-12-28" }

| **Key**                    | **Meaning**                                                                              |
|----------------------------|------------------------------------------------------------------------------------------|
| cuttingDate\`cuttingDate\` | Date (YYYY-MM-DDDate (\`YYYY-MM-DD\`) the billing cycle is cut and the invoice generated |
| dueDuration\`dueDuration\` | Number of days after the invoice date until payment is due                               |
| collectDate\`collectDate\` | Date (YYYY-MM-DDDate (\`YYYY-MM-DD\`) the money is collected                             |

Settings is a single record, so the methods are:

| **Method** | **Path**               | **Purpose**                                             |
|------------|------------------------|---------------------------------------------------------|
| GET        | /settings\`/settings\` | Get the current settings                                |
| POST       | /settings\`/settings\` | Create the settings (only if none exist; otherwise 409) |
| PUT        | /settings\`/settings\` | Update the settings                                     |
| DELETE     | /settings\`/settings\` | Reset to defaults                                       |

There is no {id}There is no \`{id}\`, because the record is a singleton.

## 1.10 Invoices

| **Method** | **Path**                                                                         | **Query**                                                 | **Purpose**                                         |
|------------|----------------------------------------------------------------------------------|-----------------------------------------------------------|-----------------------------------------------------|
| GET        | /organization/invoice/{orgId}\`/organization/invoice/{orgId}\`                   | startDate\`startDate\`, endDate\`startDate\`, \`endDate\` | Get the existing invoice(s) of an org in that range |
| POST       | /organization/generate-invoice/{orgId}\`/organization/generate-invoice/{orgId}\` | startDate\`startDate\`, endDate\`startDate\`, \`endDate\` | Generate a new invoice for the range                |

> *generate-invoice\`generate-invoice\` is a POST because it creates data.*

Invoice object (single invoice):

> {  
> "message": "success",  
> "data": {  
> "invoiceNum": "INV-2026-0001",  
> "orgName": "Future School",  
> "orgNameAr": "مدرسة المستقبل",  
> "startDate": "2026-10-01",  
> "endDate": "2026-10-31",  
> "paidStatus": "unpaid",  
> "summary": { "totalStudents": 120, "totalVehicles": 6 },  
> "cash": 1800.0,  
> "remainingCash": 1800.0  
> }  
> }

- cash\`cash\` is the total invoice amount. remainingCash\`cash\` is the total invoice amount. \`remainingCash\` is what is still unpaid.

- GET returns dataGET returns \`data\` as an **array**GET returns \`data\` as an \*\*array\*\* of invoices if several fall in the range. POST returns the single created invoice.

## 1.11 Role permissions: \`/role/permissions\`

### GET \`/role/permissions\`

Returns all assignable permissions. nameReturns all assignable permissions. \`name\` is the permission key (used in role requests); nameArReturns all assignable permissions. \`name\` is the permission key (used in role requests); \`nameAr\` is its Arabic display label.

> {  
> "message": "success",  
> "data": \[  
> { "name": "organizations", "nameAr": "المؤسسات", "actions": \["view", "create", "update", "delete"\] },  
> { "name": "vehicles", "nameAr": "المركبات", "actions": \["view", "create", "update", "delete"\] }  
> \]  
> }

## 1.12 Role: \`/role\`

Request:

> {  
> "name": "Support",  
> "nameAr": "الدعم",  
> "permissions": \[  
> { "name": "organizations", "actions": \["view"\] }  
> \]  
> }
>
> *The notes spell the key permissonsThe notes spell the key \`permissons\`. The contract fixes it to **\`permissions\`**The notes spell the key \`permissons\`. The contract fixes it to \*\*\`permissions\`\*\*.*

Resource:

> { "id": "r1", "name": "Support", "nameAr": "الدعم", "permissions": \[{ "name": "organizations", "actions": \["view"\] }\] }

Methods: GET, GET /{id}Methods: GET, GET \`/{id}\`, POST, PUT /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`. Deleting a role that is assigned to admins returns 409.

## 1.13 Admin: \`/admin\`

Request: { "name": "Ali", "email": "ali@x.com", "password": "123456", "roleId": "r1" }Request: \`{ "name": "Ali", "email": "ali@x.com", "password": "123456", "roleId": "r1" }\`

On PUT, passwordOn PUT, \`password\` is optional.

Resource: { "id": "a1", "name": "Ali", "email": "ali@x.com", "roleId": "r1", "roleName": "Support", "roleNameAr": "الدعم" }Resource: \`{ "id": "a1", "name": "Ali", "email": "ali@x.com", "roleId": "r1", "roleName": "Support", "roleNameAr": "الدعم" }\`

Methods: GET, GET /{id}Methods: GET, GET \`/{id}\`, POST, PUT /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 1.14 Zones: \`/zones\`

A zone is defined **one of two ways**A zone is defined \*\*one of two ways\*\*, selected by zoneTypeA zone is defined \*\*one of two ways\*\*, selected by \`zoneType\`:

1.  circle\`circle\`: a center point and a radius.

2.  polygon\`polygon\`: a list of points forming a polygon.

Request:

> // circle  
> {  
> "name": "Nasr City A",  
> "nameAr": "مدينة نصر أ",  
> "cityId": "c1",  
> "zoneType": "circle",  
> "centerOfCoverageArea": { "lat": 30.0561, "lng": 31.3301 },  
> "coverageAreaRadius": 2500,  
> "points": null  
> }
>
> // polygon  
> {  
> "name": "Maadi B",  
> "nameAr": "المعادي ب",  
> "cityId": "c1",  
> "zoneType": "polygon",  
> "points": \[  
> { "lat": 29.96, "lng": 31.25 },  
> { "lat": 29.97, "lng": 31.27 },  
> { "lat": 29.95, "lng": 31.28 }  
> \],  
> "centerOfCoverageArea": null,  
> "coverageAreaRadius": null  
> }

Rules:

- zoneType: circle\`zoneType: circle\` requires centerOfCoverageArea\`zoneType: circle\` requires \`centerOfCoverageArea\` and coverageAreaRadius\`zoneType: circle\` requires \`centerOfCoverageArea\` and \`coverageAreaRadius\` (in **meters**\`zoneType: circle\` requires \`centerOfCoverageArea\` and \`coverageAreaRadius\` (in \*\*meters\*\*). points\`zoneType: circle\` requires \`centerOfCoverageArea\` and \`coverageAreaRadius\` (in \*\*meters\*\*). \`points\` must be null\`zoneType: circle\` requires \`centerOfCoverageArea\` and \`coverageAreaRadius\` (in \*\*meters\*\*). \`points\` must be \`null\`.

- zoneType: polygon\`zoneType: polygon\` requires points\`zoneType: polygon\` requires \`points\` (min 3). The circle fields must be null\`zoneType: polygon\` requires \`points\` (min 3). The circle fields must be \`null\`.

- zoneType\`zoneType\` tells the backend and frontend which mode is used.

Resource: the same keys plus idResource: the same keys plus \`id\`, cityNameResource: the same keys plus \`id\`, \`cityName\` and cityNameArResource: the same keys plus \`id\`, \`cityName\` and \`cityNameAr\`.

Methods: GET (filter cityIdMethods: GET (filter \`cityId\`), GET /{id}Methods: GET (filter \`cityId\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (filter \`cityId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (filter \`cityId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

# PART 2: ORGANIZATION ADMIN (\`/api/organization\`)

Every data endpoint in this part is automatically scoped to the logged-in organization. No orgIdEvery data endpoint in this part is automatically scoped to the logged-in organization. No \`orgId\` is sent.

## 2.1 Auth

### POST \`/login\`

Request: { "email": "...", "password": "..." }Request: \`{ "email": "...", "password": "..." }\`. Response: identical to the Super Admin login (userRequest: \`{ "email": "...", "password": "..." }\`. Response: identical to the Super Admin login (\`user\` + tokenRequest: \`{ "email": "...", "password": "..." }\`. Response: identical to the Super Admin login (\`user\` + \`token\`).

## 2.2 Dashboard

### GET \`/dashboard\`

Query: startDateQuery: \`startDate\`, endDateQuery: \`startDate\`, \`endDate\`, and optional tripStatusQuery: \`startDate\`, \`endDate\`, and optional \`tripStatus\` (notStartedQuery: \`startDate\`, \`endDate\`, and optional \`tripStatus\` (\`notStarted\`, inProgressQuery: \`startDate\`, \`endDate\`, and optional \`tripStatus\` (\`notStarted\`, \`inProgress\`, finishedQuery: \`startDate\`, \`endDate\`, and optional \`tripStatus\` (\`notStarted\`, \`inProgress\`, \`finished\`, canceledQuery: \`startDate\`, \`endDate\`, and optional \`tripStatus\` (\`notStarted\`, \`inProgress\`, \`finished\`, \`canceled\`) for the graph filters.

> {  
> "message": "success",  
> "data": {  
> "vehiclesNum": 10,  
> "driversNum": 12,  
> "coordinatorsNum": 10,  
> "studentsNum": 300,  
> "activeRides": 3,  
> "completedRides": 120,  
> "routes": 8,  
> "canceledRides": 4,  
> "morningRides": 70,  
> "afternoonRides": 54  
> }  
> }
>
> *The notes had typos (vehicelsNumThe notes had typos (\`vehicelsNum\`). The contract uses vehiclesNumThe notes had typos (\`vehicelsNum\`). The contract uses \`vehiclesNum\`.*

For the trip-status graphs, the dashboard also returns:

> "tripsByStatus": { "notStarted": 20, "inProgress": 3, "finished": 120, "canceled": 4 }

## 2.3 Admins, roles, permissions

These work **exactly like Super Admin sections 1.11, 1.12 and 1.13**These work \*\*exactly like Super Admin sections 1.11, 1.12 and 1.13\*\*, with the same keys and shapes. They are scoped to the organization.

- GET /role/permissionsGET \`/role/permissions\`: permissions available to org roles. This is a different list from the Super Admin's.

- /role\`/role\`: GET, GET /{id}\`/role\`: GET, GET \`/{id}\`, POST, PUT /{id}\`/role\`: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}\`/role\`: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`

- /admin\`/admin\`: GET, GET /{id}\`/admin\`: GET, GET \`/{id}\`, POST, PUT /{id}\`/admin\`: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}\`/admin\`: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`

## 2.4 Vehicle types

### GET \`/vehicles/types\`

Read-only. Returns only types with status = activeRead-only. Returns only types with \`status = active\`.

> { "message": "success", "data": \[{ "id": "vt1", "name": "Mini bus", "nameAr": "ميني باص" }\] }

## 2.5 Vehicles: \`/vehicles\`

Request (JSON; images per **0.6**Request (JSON; images per \*\*0.6\*\*):

| **Key**                                | **Type (request)**       | **Type (response)** | **Required**  |     |
|----------------------------------------|--------------------------|---------------------|---------------|-----|
| busNum\`busNum\`                       | string                   | string              | yes           |     |
| plateNum\`plateNum\`                   | string                   | string              | yes           |     |
| maxSeats\`maxSeats\`                   | integer                  | integer             | yes           |     |
| licenseImage\`licenseImage\`           | FileUpload\`FileUpload\` | URL string          | yes on create |     |
| licenseExpiryDate\`licenseExpiryDate\` | date                     | date                | yes           |     |
| vehicleTypeId\`vehicleTypeId\`         | string                   | string              | yes           |     |
| busImage\`busImage\`                   | FileUpload\`FileUpload\` | URL string \\       | null\`null\`  | no  |

Response: the same keys plus idResponse: the same keys plus \`id\`. Image fields are **URLs**Response: the same keys plus \`id\`. Image fields are \*\*URLs\*\*, not Base64. It also returns vehicleTypeNameResponse: the same keys plus \`id\`. Image fields are \*\*URLs\*\*, not Base64. It also returns \`vehicleTypeName\` and vehicleTypeNameArResponse: the same keys plus \`id\`. Image fields are \*\*URLs\*\*, not Base64. It also returns \`vehicleTypeName\` and \`vehicleTypeNameAr\`.

Methods: GET (filters vehicleTypeIdMethods: GET (filters \`vehicleTypeId\`), GET /{id}Methods: GET (filters \`vehicleTypeId\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (filters \`vehicleTypeId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (filters \`vehicleTypeId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 2.6 Drivers: \`/drivers\`

Request (JSON; images per **0.6**Request (JSON; images per \*\*0.6\*\*):

| **Key**                                | **Type (request)**       | **Type (response)** | **Required**                        |     |
|----------------------------------------|--------------------------|---------------------|-------------------------------------|-----|
| name\`name\`                           | string                   | string              | yes                                 |     |
| phone\`phone\`                         | string                   | string              | yes (unique, used for mobile login) |     |
| password\`password\`                   | string                   | —                   | yes on create                       |     |
| nationalId\`nationalId\`               | string                   | string              | yes                                 |     |
| licenseExpiryDate\`licenseExpiryDate\` | date                     | date                | yes                                 |     |
| licenseImage\`licenseImage\`           | FileUpload\`FileUpload\` | URL string          | yes on create                       |     |
| driverImage\`driverImage\`             | FileUpload\`FileUpload\` | URL string \\       | null\`null\`                        | no  |
| nationalIdImage\`nationalIdImage\`     | FileUpload\`FileUpload\` | URL string \\       | null\`null\`                        | no  |

Response: the same keys (**without**Response: the same keys (\*\*without\*\* passwordResponse: the same keys (\*\*without\*\* \`password\`) plus idResponse: the same keys (\*\*without\*\* \`password\`) plus \`id\`. Image fields are **URLs**Response: the same keys (\*\*without\*\* \`password\`) plus \`id\`. Image fields are \*\*URLs\*\*.

Methods: GET, GET /{id}Methods: GET, GET \`/{id}\`, POST, PUT /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 2.7 Coordinators: \`/coordinators\`

Same as drivers **without**Same as drivers \*\*without\*\* licenseExpiryDateSame as drivers \*\*without\*\* \`licenseExpiryDate\` and licenseImageSame as drivers \*\*without\*\* \`licenseExpiryDate\` and \`licenseImage\` (JSON + **0.6**Same as drivers \*\*without\*\* \`licenseExpiryDate\` and \`licenseImage\` (JSON + \*\*0.6\*\*):

| **Key**                                                                               | **Type (request)**       | **Type (response)** | **Required**  |     |
|---------------------------------------------------------------------------------------|--------------------------|---------------------|---------------|-----|
| name\`name\`, phone\`name\`, \`phone\`, nationalId\`name\`, \`phone\`, \`nationalId\` | string                   | string              | yes           |     |
| password\`password\`                                                                  | string                   | —                   | yes on create |     |
| driverImage\`driverImage\`                                                            | FileUpload\`FileUpload\` | URL string \\       | null\`null\`  | no  |
| nationalIdImage\`nationalIdImage\`                                                    | FileUpload\`FileUpload\` | URL string \\       | null\`null\`  | no  |

Response: the same keys (**without**Response: the same keys (\*\*without\*\* passwordResponse: the same keys (\*\*without\*\* \`password\`) plus idResponse: the same keys (\*\*without\*\* \`password\`) plus \`id\`.

Methods: GET, GET /{id}Methods: GET, GET \`/{id}\`, POST, PUT /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

> *The mobile app does not tell drivers and coordinators apart. Both log in on /api/driversThe mobile app does not tell drivers and coordinators apart. Both log in on \`/api/drivers\`, and both are assigned to trips. See the notes in Part 3.*

## 2.8 Students: \`/students\`

A student is one person in the whole platform, not a new person per school. studentCodeA student is one person in the whole platform, not a new person per school. \`studentCode\` is created once and never changes, including when the student moves to another organization. The name, photo, and parent phone stay with the student. The organization, grade, classroom, and zone are the school placement and change on transfer.

### Create a new student

POST /studentsPOST \`/students\` (JSON; image per **0.6**POST \`/students\` (JSON; image per \*\*0.6\*\*). Used only when the child does not already exist.

| **Key**                      | **Type (request)**       | **Type (response)** | **Required**       |     |
|------------------------------|--------------------------|---------------------|--------------------|-----|
| name\`name\`                 | string                   | string              | yes                |     |
| grade\`grade\`               | string                   | string              | yes                |     |
| classroom\`classroom\`       | string                   | string              | yes                |     |
| zoneId\`zoneId\`             | string                   | string              | yes                |     |
| parentNum\`parentNum\`       | string                   | string              | yes (parent phone) |     |
| studentImage\`studentImage\` | FileUpload\`FileUpload\` | URL string \\       | null\`null\`       | no  |
| studentCode\`studentCode\`   | not sent                 | string              | generated          |     |

Response: the same keys plus idResponse: the same keys plus \`id\`, studentCodeResponse: the same keys plus \`id\`, \`studentCode\`, zoneNameResponse: the same keys plus \`id\`, \`studentCode\`, \`zoneName\`, and zoneNameArResponse: the same keys plus \`id\`, \`studentCode\`, \`zoneName\`, and \`zoneNameAr\`.

- studentCode\`studentCode\` is **generated by the server**\`studentCode\` is \*\*generated by the server\*\* on the first create. It is unique, read-only, and never sent in a create or update body. The organization gives this code to the parent. The parent types it in the parent app.

### Find an existing student

GET /students/existingGET \`/students/existing\`

Query: searchQuery: \`search\` (name or exact studentCodeQuery: \`search\` (name or exact \`studentCode\`).

Returns students who are **not**Returns students who are \*\*not\*\* already in this organization, including students who currently belong to another organization and students who currently belong to none. The school uses this list to choose the child instead of typing the data again.

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "s1",  
> "studentCode": "STU-0001",  
> "name": "Ahmed",  
> "studentImage": "https://.../s1.png",  
> "parentNum": "+2012...",  
> "currentOrganization": {  
> "id": "o1",  
> "name": "Future School",  
> "nameAr": "مدرسة المستقبل"  
> }  
> }  
> \]  
> }

currentOrganization\`currentOrganization\` is null\`currentOrganization\` is \`null\` when the student is not in any organization. An empty search returns an empty list. This list is not paged beyond the normal page\`currentOrganization\` is \`null\` when the student is not in any organization. An empty search returns an empty list. This list is not paged beyond the normal \`page\` and limit\`currentOrganization\` is \`null\` when the student is not in any organization. An empty search returns an empty list. This list is not paged beyond the normal \`page\` and \`limit\`.

### Add an existing student to this organization

POST /students/add-existingPOST \`/students/add-existing\`

> {  
> "studentId": "s1",  
> "grade": "5",  
> "classroom": "A",  
> "zoneId": "z9"  
> }

This places the existing student in the logged-in organization. It does not create a new student and does not change idThis places the existing student in the logged-in organization. It does not create a new student and does not change \`id\`, studentCodeThis places the existing student in the logged-in organization. It does not create a new student and does not change \`id\`, \`studentCode\`, nameThis places the existing student in the logged-in organization. It does not create a new student and does not change \`id\`, \`studentCode\`, \`name\`, studentImageThis places the existing student in the logged-in organization. It does not create a new student and does not change \`id\`, \`studentCode\`, \`name\`, \`studentImage\`, or parentNumThis places the existing student in the logged-in organization. It does not create a new student and does not change \`id\`, \`studentCode\`, \`name\`, \`studentImage\`, or \`parentNum\`.

- The new grade, classroom, and zone replace the previous placement.

- If the student was in another organization, that organization loses the student. Only one organization has the student at a time.

- Response: the same student resource as GET /students/{id}Response: the same student resource as GET \`/students/{id}\`.

- 404 if studentId404 if \`studentId\` does not exist. 409 if the student is already in this organization.

### Update, list, and remove

| **Method** | **Path**                         | **Behavior**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
|------------|----------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| GET        | /students\`/students\`           | Students **of this organization only**Students \*\*of this organization only\*\*. Filters: gradeStudents \*\*of this organization only\*\*. Filters: \`grade\`, classroomStudents \*\*of this organization only\*\*. Filters: \`grade\`, \`classroom\`, zoneIdStudents \*\*of this organization only\*\*. Filters: \`grade\`, \`classroom\`, \`zoneId\`, searchStudents \*\*of this organization only\*\*. Filters: \`grade\`, \`classroom\`, \`zoneId\`, \`search\` (name or studentCodeStudents \*\*of this organization only\*\*. Filters: \`grade\`, \`classroom\`, \`zoneId\`, \`search\` (name or \`studentCode\`).                                                                                                                                                                                                                                                                                                                                                                 |
| GET        | /students/{id}\`/students/{id}\` | One student of this organization. 404 if the student is not in this organization.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| PUT        | /students/{id}\`/students/{id}\` | Updates this organization's placement and the personal data (nameUpdates this organization's placement and the personal data (\`name\`, parentNumUpdates this organization's placement and the personal data (\`name\`, \`parentNum\`, studentImageUpdates this organization's placement and the personal data (\`name\`, \`parentNum\`, \`studentImage\`, gradeUpdates this organization's placement and the personal data (\`name\`, \`parentNum\`, \`studentImage\`, \`grade\`, classroomUpdates this organization's placement and the personal data (\`name\`, \`parentNum\`, \`studentImage\`, \`grade\`, \`classroom\`, zoneIdUpdates this organization's placement and the personal data (\`name\`, \`parentNum\`, \`studentImage\`, \`grade\`, \`classroom\`, \`zoneId\`). Cannot change studentCodeUpdates this organization's placement and the personal data (\`name\`, \`parentNum\`, \`studentImage\`, \`grade\`, \`classroom\`, \`zoneId\`). Cannot change \`studentCode\`. |
| DELETE     | /students/{id}\`/students/{id}\` | Removes the student from **this organization only**Removes the student from \*\*this organization only\*\*. The person and studentCodeRemoves the student from \*\*this organization only\*\*. The person and \`studentCode\` stay in the system so another organization can find and add the student later.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

While the student is in this organization, the response also includes zoneNameWhile the student is in this organization, the response also includes \`zoneName\` and zoneNameArWhile the student is in this organization, the response also includes \`zoneName\` and \`zoneNameAr\`.

## 2.9 Zones: \`/zones\`

Methods: **GET**Methods: \*\*GET\*\* (list), **GET \`/{id}\`**Methods: \*\*GET\*\* (list), \*\*GET \`/{id}\`\*\*, **PUT \`/{id}\`**Methods: \*\*GET\*\* (list), \*\*GET \`/{id}\`\*\*, \*\*PUT \`/{id}\`\*\* only. The org cannot create or delete zones.

The request and response shapes are the same as Super Admin 1.14. The org can edit the zones of its own city. Zones are visible to all orgs in their city.

## 2.10 Invoice: \`/invoice\`

### GET \`/invoice\`

Query: startDateQuery: \`startDate\`, endDateQuery: \`startDate\`, \`endDate\`. Response: the same invoice object as Super Admin 1.10, but only for the logged-in organization (no orgIdQuery: \`startDate\`, \`endDate\`. Response: the same invoice object as Super Admin 1.10, but only for the logged-in organization (no \`orgId\`). dataQuery: \`startDate\`, \`endDate\`. Response: the same invoice object as Super Admin 1.10, but only for the logged-in organization (no \`orgId\`). \`data\` is an array of invoices.

## 2.11 Profile: \`/profile\`

### GET \`/profile\`

Returns the organization's details, in the same shape as the Super Admin organization resource (1.6, without passwordReturns the organization's details, in the same shape as the Super Admin organization resource (1.6, without \`password\`).

## 2.12 Pickup points: \`/pickup-points\`

Request:

> {  
> "pickupPointName": "Gate 3",  
> "pickupPointNameAr": "البوابة 3",  
> "address": "12 Street, Nasr City",  
> "addressAr": "12 شارع، مدينة نصر",  
> "lat": 30.0561,  
> "lng": 31.3301,  
> "zoneId": "z1"  
> }

Response: the same keys plus idResponse: the same keys plus \`id\`, zoneNameResponse: the same keys plus \`id\`, \`zoneName\` and zoneNameArResponse: the same keys plus \`id\`, \`zoneName\` and \`zoneNameAr\`.

Methods: GET (filter zoneIdMethods: GET (filter \`zoneId\`), GET /{id}Methods: GET (filter \`zoneId\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (filter \`zoneId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (filter \`zoneId\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 2.13 Routes: \`/route\`

Request:

> {  
> "routeName": "Route 1",  
> "routeNameAr": "الخط 1",  
> "pickupPoints": \[  
> { "pickupPointId": "p1", "order": 1 },  
> { "pickupPointId": "p2", "order": 2 }  
> \]  
> }

order\`order\` is the **track order**\`order\` is the \*\*track order\*\*: the sequence the bus visits the pickup points, starting at 1. It must be unique and continuous (1, 2, 3, …) with no gaps. The driver app follows this order and cannot skip a stop.

Response:

> {  
> "id": "rt1",  
> "routeName": "Route 1",  
> "routeNameAr": "الخط 1",  
> "pickupPoints": \[  
> { "pickupPointId": "p1", "pickupPointName": "Gate 3", "pickupPointNameAr": "البوابة 3", "lat": 30.05, "lng": 31.33, "order": 1 }  
> \]  
> }

Methods: GET, GET /{id}Methods: GET, GET \`/{id}\`, POST, PUT /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET, GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 2.14 Trips: \`/trips\`

Request:

> {  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "rideType": "morning",  
> "frequency": "repeat",  
> "repeatType": "limited",  
> "startDate": "2026-12-01",  
> "endDate": "2026-12-31",  
> "startTime": "07:00",  
> "driverId": "d1",  
> "routeId": "rt1",  
> "vehicleId": "v1",  
> "coordinatorId": "co1",  
> "students": \[{ "studentId": "s1" }, { "studentId": "s2" }\]  
> }

Conditional rules:

| **Condition**                                    | **Required**                                                                                                                                                                                          |
|--------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| frequency = once\`frequency = once\`             | startDate\`startDate\` only (the trip date). repeatType\`startDate\` only (the trip date). \`repeatType\` and endDate\`startDate\` only (the trip date). \`repeatType\` and \`endDate\` are not sent. |
| frequency = repeat\`frequency = repeat\`         | repeatType\`repeatType\` is required                                                                                                                                                                  |
| repeatType = limited\`repeatType = limited\`     | startDate\`startDate\` and endDate\`startDate\` and \`endDate\`                                                                                                                                       |
| repeatType = unlimited\`repeatType = unlimited\` | startDate\`startDate\` only                                                                                                                                                                           |

> *startTime\`startTime\` (HH:mm\`startTime\` (\`HH:mm\`) is the scheduled start time, used by the mobile app and parent notifications.*

Response:

> {  
> "id": "t1",  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "rideType": "morning",  
> "frequency": "repeat",  
> "repeatType": "limited",  
> "startDate": "2026-12-01",  
> "endDate": "2026-12-31",  
> "startTime": "07:00",  
> "status": "notStarted",  
> "driver": { "id": "d1", "name": "Omar" },  
> "coordinator": { "id": "co1", "name": "Sara" },  
> "vehicle": { "id": "v1", "busNum": "12", "plateNum": "ABC123" },  
> "route": { "id": "rt1", "routeName": "Route 1", "routeNameAr": "الخط 1" },  
> "students": \[{ "id": "s1", "name": "Ahmed", "studentCode": "STU-0001" }\]  
> }

- status\`status\` is set by the server and starts as notStarted\`status\` is set by the server and starts as \`notStarted\`. It moves to inProgress\`status\` is set by the server and starts as \`notStarted\`. It moves to \`inProgress\` when the driver starts the trip, and to finished\`status\` is set by the server and starts as \`notStarted\`. It moves to \`inProgress\` when the driver starts the trip, and to \`finished\` when the driver ends it. It cannot be sent in a request.

- canceled\`canceled\` is set when the org deletes or cancels an upcoming trip. The dashboard shows canceledRides\`canceled\` is set when the org deletes or cancels an upcoming trip. The dashboard shows \`canceledRides\`. DELETE on an inProgress\`canceled\` is set when the org deletes or cancels an upcoming trip. The dashboard shows \`canceledRides\`. DELETE on an \`inProgress\` trip returns 409.

- Each student is assigned to one pickup point of the trip's route (pickupPointIdEach student is assigned to one pickup point of the trip's route (\`pickupPointId\`). That assignment is what the alerts in 2.15 and 3.5 are sent for.

Methods: GET (filters statusMethods: GET (filters \`status\`, rideTypeMethods: GET (filters \`status\`, \`rideType\`, driverIdMethods: GET (filters \`status\`, \`rideType\`, \`driverId\`, vehicleIdMethods: GET (filters \`status\`, \`rideType\`, \`driverId\`, \`vehicleId\`, startDateMethods: GET (filters \`status\`, \`rideType\`, \`driverId\`, \`vehicleId\`, \`startDate\`, endDateMethods: GET (filters \`status\`, \`rideType\`, \`driverId\`, \`vehicleId\`, \`startDate\`, \`endDate\`), GET /{id}Methods: GET (filters \`status\`, \`rideType\`, \`driverId\`, \`vehicleId\`, \`startDate\`, \`endDate\`), GET \`/{id}\`, POST, PUT /{id}Methods: GET (filters \`status\`, \`rideType\`, \`driverId\`, \`vehicleId\`, \`startDate\`, \`endDate\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE /{id}Methods: GET (filters \`status\`, \`rideType\`, \`driverId\`, \`vehicleId\`, \`startDate\`, \`endDate\`), GET \`/{id}\`, POST, PUT \`/{id}\`, DELETE \`/{id}\`.

## 2.15 Trip track: pickup point statuses and alerts

A trip in progress is tracked stop by stop, in the route orderA trip in progress is tracked stop by stop, in the route \`order\`. Every pickup point on the trip has its own status, and reaching a stop produces alerts.

### Pickup point status

| **Status**                 | **Meaning**                                                                                                                                                                                                                                                    |
|----------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| pending\`pending\`         | Not reached yet, and not the next stop                                                                                                                                                                                                                         |
| approaching\`approaching\` | The bus is exactly **one pickup point away**The bus is exactly \*\*one pickup point away\*\* (the previous stop is completedThe bus is exactly \*\*one pickup point away\*\* (the previous stop is \`completed\`, or this is stop 1 and the trip just started) |
| arrived\`arrived\`         | The bus is **at this pickup point now**The bus is \*\*at this pickup point now\*\*                                                                                                                                                                             |
| completed\`completed\`     | The bus has left this pickup point and moved on                                                                                                                                                                                                                |

Only one pickup point is arrivedOnly one pickup point is \`arrived\` at a time, and only the stop immediately after it (or after the last completedOnly one pickup point is \`arrived\` at a time, and only the stop immediately after it (or after the last \`completed\` stop) is approachingOnly one pickup point is \`arrived\` at a time, and only the stop immediately after it (or after the last \`completed\` stop) is \`approaching\`. All earlier stops are completedOnly one pickup point is \`arrived\` at a time, and only the stop immediately after it (or after the last \`completed\` stop) is \`approaching\`. All earlier stops are \`completed\`; all later stops are pendingOnly one pickup point is \`arrived\` at a time, and only the stop immediately after it (or after the last \`completed\` stop) is \`approaching\`. All earlier stops are \`completed\`; all later stops are \`pending\`.

When the trip is notStartedWhen the trip is \`notStarted\`, every pickup point is pendingWhen the trip is \`notStarted\`, every pickup point is \`pending\`. Starting the trip sets stop order = 1When the trip is \`notStarted\`, every pickup point is \`pending\`. Starting the trip sets stop \`order = 1\` to approachingWhen the trip is \`notStarted\`, every pickup point is \`pending\`. Starting the trip sets stop \`order = 1\` to \`approaching\`.

### GET \`/trips/{id}/track\`

Live track for the organization dashboard. Returns 409 if the trip is notStartedLive track for the organization dashboard. Returns 409 if the trip is \`notStarted\`.

> {  
> "message": "success",  
> "data": {  
> "tripId": "t1",  
> "tripStatus": "inProgress",  
> "currentPickupPointId": "p2",  
> "pickupPoints": \[  
> {  
> "pickupPointId": "p1",  
> "pickupPointName": "Gate 3",  
> "pickupPointNameAr": "البوابة 3",  
> "order": 1,  
> "status": "completed",  
> "arrivedAt": "2026-12-01T05:10:00Z",  
> "completedAt": "2026-12-01T05:14:00Z"  
> },  
> {  
> "pickupPointId": "p2",  
> "pickupPointName": "Gate 5",  
> "pickupPointNameAr": "البوابة 5",  
> "order": 2,  
> "status": "arrived",  
> "arrivedAt": "2026-12-01T05:22:00Z",  
> "completedAt": null  
> },  
> {  
> "pickupPointId": "p3",  
> "pickupPointName": "Main Street",  
> "pickupPointNameAr": "الشارع الرئيسي",  
> "order": 3,  
> "status": "approaching",  
> "arrivedAt": null,  
> "completedAt": null  
> }  
> \]  
> }  
> }

currentPickupPointId\`currentPickupPointId\` is the stop whose status is arrived\`currentPickupPointId\` is the stop whose status is \`arrived\`, or the approaching\`currentPickupPointId\` is the stop whose status is \`arrived\`, or the \`approaching\` stop when the bus is between stops. It is null\`currentPickupPointId\` is the stop whose status is \`arrived\`, or the \`approaching\` stop when the bus is between stops. It is \`null\` when the trip is finished\`currentPickupPointId\` is the stop whose status is \`arrived\`, or the \`approaching\` stop when the bus is between stops. It is \`null\` when the trip is \`finished\`.

### Alerts

The server creates an alert at the two moments below. The organization reads them here; the driver app reads the same alerts in 3.5.

| **alertType\`alertType\`** | **When it is created**                                                                                | **Who it is for**                                                                                         |
|----------------------------|-------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| approaching\`approaching\` | A pickup point becomes approachingA pickup point becomes \`approaching\` (the bus is one stop away)   | The students assigned to **that**The students assigned to \*\*that\*\* pickup point, and the organization |
| arrived\`arrived\`         | A pickup point becomes arrivedA pickup point becomes \`arrived\` (the bus is at the pickup point now) | The students assigned to **that**The students assigned to \*\*that\*\* pickup point, and the organization |

### GET \`/trips/{id}/alerts\`

Query: pickupPointIdQuery: \`pickupPointId\` (optional). Newest first.

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "al2",  
> "tripId": "t1",  
> "alertType": "arrived",  
> "pickupPointId": "p2",  
> "pickupPointName": "Gate 5",  
> "pickupPointNameAr": "البوابة 5",  
> "order": 2,  
> "students": \[{ "id": "s2", "name": "Mona", "parentNum": "+2013..." }\],  
> "createdAt": "2026-12-01T05:22:00Z"  
> },  
> {  
> "id": "al1",  
> "tripId": "t1",  
> "alertType": "approaching",  
> "pickupPointId": "p2",  
> "pickupPointName": "Gate 5",  
> "pickupPointNameAr": "البوابة 5",  
> "order": 2,  
> "students": \[{ "id": "s2", "name": "Mona", "parentNum": "+2013..." }\],  
> "createdAt": "2026-12-01T05:14:00Z"  
> }  
> \]  
> }

Each alert lists only the students whose pickupPointIdEach alert lists only the students whose \`pickupPointId\` is that stop, with the parent phone, so the organization can see who was notified.

The same driver actions also notify the parent app. Parent notification rules are in Part 4. driverComingThe same driver actions also notify the parent app. Parent notification rules are in Part 4. \`driverComing\` is sent when the bus is at the stop immediately before that student's stop. arrivedThe same driver actions also notify the parent app. Parent notification rules are in Part 4. \`driverComing\` is sent when the bus is at the stop immediately before that student's stop. \`arrived\` is sent when the bus is at the student's own stop. stopUpdatedThe same driver actions also notify the parent app. Parent notification rules are in Part 4. \`driverComing\` is sent when the bus is at the stop immediately before that student's stop. \`arrived\` is sent when the bus is at the student's own stop. \`stopUpdated\` is sent for every other check on that student's trip.

# PART 3: DRIVER / COORDINATOR MOBILE APP (\`/api/drivers\`)

> *The driver and the coordinator of the bus are **the same entity**The driver and the coordinator of the bus are \*\*the same entity\*\* in the app. Both log in with their phone and password. Both see the trips assigned to them, either as driverIdThe driver and the coordinator of the bus are \*\*the same entity\*\* in the app. Both log in with their phone and password. Both see the trips assigned to them, either as \`driverId\` or as coordinatorIdThe driver and the coordinator of the bus are \*\*the same entity\*\* in the app. Both log in with their phone and password. Both see the trips assigned to them, either as \`driverId\` or as \`coordinatorId\`, in the same way.*

## 3.1 Login

### POST \`/login\`

> { "phone": "+201000000000", "password": "123456" }

Response:

> {  
> "message": "success",  
> "data": {  
> "user": {  
> "id": "d1",  
> "name": "Omar",  
> "phone": "+201000000000",  
> "image": "https://.../d1.png",  
> "role": "driver"  
> },  
> "token": "eyJhbGciOi..."  
> }  
> }

role\`role\` is driver\`role\` is \`driver\` or coordinator\`role\` is \`driver\` or \`coordinator\`. It is informational only.

## 3.2 Profile

### GET \`/profile\`

Returns { id, name, phone, nationalId, image, role, organizationName }Returns \`{ id, name, phone, nationalId, image, role, organizationName }\`. **\`image\`**Returns \`{ id, name, phone, nationalId, image, role, organizationName }\`. \*\*\`image\`\*\* is an HTTPS **URL**Returns \`{ id, name, phone, nationalId, image, role, organizationName }\`. \*\*\`image\`\*\* is an HTTPS \*\*URL\*\* (or nullReturns \`{ id, name, phone, nationalId, image, role, organizationName }\`. \*\*\`image\`\*\* is an HTTPS \*\*URL\*\* (or \`null\`), never Base64. See **0.6**Returns \`{ id, name, phone, nationalId, image, role, organizationName }\`. \*\*\`image\`\*\* is an HTTPS \*\*URL\*\* (or \`null\`), never Base64. See \*\*0.6\*\*.

### PUT \`/profile\` (JSON)

Editable fields:

| **Key**              | **Type (request)**                  | **Type (response)** |              |
|----------------------|-------------------------------------|---------------------|--------------|
| name\`name\`         | string                              | string              |              |
| phone\`phone\`       | string                              | string              |              |
| password\`password\` | string (optional)                   | never returned      |              |
| image\`image\`       | FileUpload\`FileUpload\` (optional) | URL string \\       | null\`null\` |

Omit imageOmit \`image\` or send nullOmit \`image\` or send \`null\` to keep the current photo; send FileUploadOmit \`image\` or send \`null\` to keep the current photo; send \`FileUpload\` to replace it (**0.6**Omit \`image\` or send \`null\` to keep the current photo; send \`FileUpload\` to replace it (\*\*0.6\*\*). All other fields are read-only. Response: the updated profile with imageOmit \`image\` or send \`null\` to keep the current photo; send \`FileUpload\` to replace it (\*\*0.6\*\*). All other fields are read-only. Response: the updated profile with \`image\` as a URL.

## 3.3 Logout

### POST \`/logout\`

No body. Invalidates the token. Response: { "message": "success", "data": {} }No body. Invalidates the token. Response: \`{ "message": "success", "data": {} }\`.

## 3.4 Trips

### GET \`/trips\`

Returns only trips assigned to the logged-in user. Query: startDateReturns only trips assigned to the logged-in user. Query: \`startDate\`, endDateReturns only trips assigned to the logged-in user. Query: \`startDate\`, \`endDate\`.

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "t1",  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "rideType": "morning",  
> "date": "2026-12-01",  
> "startTime": "07:00",  
> "status": "notStarted",  
> "routeName": "Route 1",  
> "routeNameAr": "الخط 1",  
> "vehicle": { "busNum": "12", "plateNum": "ABC123" },  
> "studentsCount": 25  
> }  
> \]  
> }

### GET \`/trips/{id}\`

Full trip details, including the students and their parents' phone numbers.

> {  
> "message": "success",  
> "data": {  
> "id": "t1",  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "rideType": "morning",  
> "date": "2026-12-01",  
> "startTime": "07:00",  
> "status": "notStarted",  
> "driver": { "id": "d1", "name": "Omar", "phone": "+2010..." },  
> "coordinator": { "id": "co1", "name": "Sara", "phone": "+2011..." },  
> "vehicle": { "id": "v1", "busNum": "12", "plateNum": "ABC123", "maxSeats": 30 },  
> "route": {  
> "id": "rt1",  
> "routeName": "Route 1",  
> "routeNameAr": "الخط 1",  
> "pickupPoints": \[  
> {  
> "id": "p1",  
> "pickupPointName": "Gate 3",  
> "pickupPointNameAr": "البوابة 3",  
> "address": "...",  
> "addressAr": "...",  
> "lat": 30.05,  
> "lng": 31.33,  
> "order": 1,  
> "status": "pending",  
> "arrivedAt": null,  
> "completedAt": null  
> }  
> \]  
> },  
> "students": \[  
> {  
> "id": "s1",  
> "name": "Ahmed",  
> "studentCode": "STU-0001",  
> "grade": "3",  
> "classroom": "A",  
> "image": "https://.../s1.png",  
> "parentNum": "+2012...",  
> "pickupPointId": "p1"  
> }  
> \]  
> }  
> }

A trip that is not assigned to the user returns 403 or 404.

### POST \`/trip/start\`

> { "tripId": "t1" }

Sets statusSets \`status\` to inProgressSets \`status\` to \`inProgress\` and sets the first pickup point (order = 1Sets \`status\` to \`inProgress\` and sets the first pickup point (\`order = 1\`) to approachingSets \`status\` to \`inProgress\` and sets the first pickup point (\`order = 1\`) to \`approaching\`, which creates the first approachingSets \`status\` to \`inProgress\` and sets the first pickup point (\`order = 1\`) to \`approaching\`, which creates the first \`approaching\` alert (3.5). Either the driver or the coordinator of the trip can start it. Response: { "id": "t1", "status": "inProgress", "startedAt": "2026-12-01T05:01:00Z", "currentPickupPointId": "p1" }Sets \`status\` to \`inProgress\` and sets the first pickup point (\`order = 1\`) to \`approaching\`, which creates the first \`approaching\` alert (3.5). Either the driver or the coordinator of the trip can start it. Response: \`{ "id": "t1", "status": "inProgress", "startedAt": "2026-12-01T05:01:00Z", "currentPickupPointId": "p1" }\`.

Errors: 409 if the trip is not notStartedErrors: 409 if the trip is not \`notStarted\` or the user already has another inProgressErrors: 409 if the trip is not \`notStarted\` or the user already has another \`inProgress\` trip.

### POST \`/trip/end\`

> { "tripId": "t1" }

Sets statusSets \`status\` to finishedSets \`status\` to \`finished\`. Either the driver or the coordinator of the trip can end it. Response: { "id": "t1", "status": "finished", "endedAt": "2026-12-01T06:10:00Z" }Sets \`status\` to \`finished\`. Either the driver or the coordinator of the trip can end it. Response: \`{ "id": "t1", "status": "finished", "endedAt": "2026-12-01T06:10:00Z" }\`.

Errors: 409 if the trip is not inProgressErrors: 409 if the trip is not \`inProgress\`.

> *The path is singular (/trip/startThe path is singular (\`/trip/start\`, /trip/endThe path is singular (\`/trip/start\`, \`/trip/end\`, /trip/historyThe path is singular (\`/trip/start\`, \`/trip/end\`, \`/trip/history\`, /trip/pickup-point/...The path is singular (\`/trip/start\`, \`/trip/end\`, \`/trip/history\`, \`/trip/pickup-point/...\`), while the list is plural (/tripsThe path is singular (\`/trip/start\`, \`/trip/end\`, \`/trip/history\`, \`/trip/pickup-point/...\`), while the list is plural (\`/trips\`). Backend and mobile must follow the same spelling.*

## 3.5 Pickup point tracking

The driver moves the bus through the pickup points in orderThe driver moves the bus through the pickup points in \`order\`. The app shows the track, and each move creates the alerts in 2.15.

### GET \`/trips/{id}/track\`

Same response as the organization track in 2.15. The driver uses it to show the stop list, the current stop, and each stop's status. Returns 403 if the trip is not assigned to the user, and 409 if the trip is notStartedSame response as the organization track in 2.15. The driver uses it to show the stop list, the current stop, and each stop's status. Returns 403 if the trip is not assigned to the user, and 409 if the trip is \`notStarted\`.

### POST \`/trip/pickup-point/arrive\`

The bus has reached the current pickup point. The stop must be approachingThe bus has reached the current pickup point. The stop must be \`approaching\`.

> { "tripId": "t1", "pickupPointId": "p2" }

Effects:

- That pickup point becomes arrivedThat pickup point becomes \`arrived\` and arrivedAtThat pickup point becomes \`arrived\` and \`arrivedAt\` is set.

- An arrivedAn \`arrived\` alert is created: "the bus is now at this pickup point", for the students assigned to it.

- currentPickupPointId\`currentPickupPointId\` becomes this stop.

Response:

> {  
> "message": "success",  
> "data": {  
> "tripId": "t1",  
> "pickupPointId": "p2",  
> "order": 2,  
> "status": "arrived",  
> "arrivedAt": "2026-12-01T05:22:00Z",  
> "alert": { "id": "al2", "alertType": "arrived" }  
> }  
> }

Errors: 409 if the stop is not the current approachingErrors: 409 if the stop is not the current \`approaching\` stop, or the trip is not inProgressErrors: 409 if the stop is not the current \`approaching\` stop, or the trip is not \`inProgress\`.

### POST \`/trip/pickup-point/complete\`

The bus is leaving this pickup point. The stop must be arrivedThe bus is leaving this pickup point. The stop must be \`arrived\`.

> { "tripId": "t1", "pickupPointId": "p2" }

Effects:

- That pickup point becomes completedThat pickup point becomes \`completed\` and completedAtThat pickup point becomes \`completed\` and \`completedAt\` is set.

- The next pickup point (the following orderThe next pickup point (the following \`order\`) becomes approachingThe next pickup point (the following \`order\`) becomes \`approaching\`.

- An approachingAn \`approaching\` alert is created for the students of that **next**An \`approaching\` alert is created for the students of that \*\*next\*\* stop: the bus is one pickup point away.

- If this was the last stop, no next stop is set and currentPickupPointIdIf this was the last stop, no next stop is set and \`currentPickupPointId\` becomes nullIf this was the last stop, no next stop is set and \`currentPickupPointId\` becomes \`null\`. The trip stays inProgressIf this was the last stop, no next stop is set and \`currentPickupPointId\` becomes \`null\`. The trip stays \`inProgress\` until /trip/endIf this was the last stop, no next stop is set and \`currentPickupPointId\` becomes \`null\`. The trip stays \`inProgress\` until \`/trip/end\`.

Response:

> {  
> "message": "success",  
> "data": {  
> "tripId": "t1",  
> "completedPickupPointId": "p2",  
> "nextPickupPoint": { "pickupPointId": "p3", "order": 3, "status": "approaching" },  
> "alert": { "id": "al3", "alertType": "approaching", "pickupPointId": "p3" }  
> }  
> }

nextPickupPoint\`nextPickupPoint\` and alert\`nextPickupPoint\` and \`alert\` are null\`nextPickupPoint\` and \`alert\` are \`null\` when the completed stop was the last one.

Errors: 409 if the stop is not the current arrivedErrors: 409 if the stop is not the current \`arrived\` stop, or the trip is not inProgressErrors: 409 if the stop is not the current \`arrived\` stop, or the trip is not \`inProgress\`.

### GET \`/trips/{id}/alerts\`

Same alert object as the organization endpoint in 2.15. The driver app lists the alerts already sent for this trip. Query: pickupPointIdSame alert object as the organization endpoint in 2.15. The driver app lists the alerts already sent for this trip. Query: \`pickupPointId\` (optional).

### Track rules

- Stops are handled strictly in orderStops are handled strictly in \`order\`. Arrive and complete calls for any other stop return 409.

- A stop goes pendingA stop goes \`pending\` → approachingA stop goes \`pending\` → \`approaching\` → arrivedA stop goes \`pending\` → \`approaching\` → \`arrived\` → completedA stop goes \`pending\` → \`approaching\` → \`arrived\` → \`completed\`, and never backwards.

- /trip/end\`/trip/end\` is allowed only when every pickup point is completed\`/trip/end\` is allowed only when every pickup point is \`completed\`. Otherwise it returns 409.

- Either the driver or the coordinator assigned to the trip can call arrive and complete.

- Each arrive and each complete also creates the parent notifications defined in Part 4, for every parent linked to a student on this trip.

### GET \`/trip/history\`

Query: startDateQuery: \`startDate\`, endDateQuery: \`startDate\`, \`endDate\`, pageQuery: \`startDate\`, \`endDate\`, \`page\`, limitQuery: \`startDate\`, \`endDate\`, \`page\`, \`limit\`. Returns the user's finishedQuery: \`startDate\`, \`endDate\`, \`page\`, \`limit\`. Returns the user's \`finished\` and canceledQuery: \`startDate\`, \`endDate\`, \`page\`, \`limit\`. Returns the user's \`finished\` and \`canceled\` trips, newest first.

> {  
> "message": "success",  
> "data": {  
> "items": \[  
> {  
> "id": "t1", "rideName": "Morning Route 1", "rideNameAr": "رحلة الصباح 1", "rideType": "morning",  
> "date": "2026-11-25", "status": "finished",  
> "startedAt": "2026-11-25T05:01:00Z", "endedAt": "2026-11-25T06:10:00Z",  
> "studentsCount": 25  
> }  
> \],  
> "pagination": { "page": 1, "limit": 20, "total": 40, "totalPages": 2 }  
> }  
> }

# PART 4: PARENT MOBILE APP (\`/api/parents\`)

The parent signs up and signs in with a phone number and password. The parent links one or more children by typing the studentCodeThe parent signs up and signs in with a phone number and password. The parent links one or more children by typing the \`studentCode\` the organization gave them. The home screen shows today's trip for each child and the status of every pickup point as the driver checks them.

A student code may be linked to more than one parent account, so both guardians can follow the same child.

## 4.1 Sign up

### POST \`/signup\`

> {  
> "name": "Hassan",  
> "phone": "+201222222222",  
> "password": "123456",  
> "studentCodes": \["STU-0001", "STU-0002"\]  
> }

| **Key**                      | **Type**         | **Required**              |
|------------------------------|------------------|---------------------------|
| name\`name\`                 | string           | yes                       |
| phone\`phone\`               | string           | yes, unique among parents |
| password\`password\`         | string           | yes, minimum 6            |
| studentCodes\`studentCodes\` | array of strings | yes, at least one         |

Each code must already exist. The parent cannot create a student. An unknown code returns 400, and errors\[\].fieldEach code must already exist. The parent cannot create a student. An unknown code returns 400, and \`errors\[\].field\` is studentCodesEach code must already exist. The parent cannot create a student. An unknown code returns 400, and \`errors\[\].field\` is \`studentCodes\`.

Response 201: the same shape as login (4.2). The children are already linked.

## 4.2 Login

### POST \`/login\`

> { "phone": "+201222222222", "password": "123456" }
>
> {  
> "message": "success",  
> "data": {  
> "user": {  
> "id": "pr1",  
> "name": "Hassan",  
> "phone": "+201222222222",  
> "image": null  
> },  
> "token": "eyJhbGciOi..."  
> }  
> }

401 for wrong credentials.

## 4.3 Profile

### GET \`/profile\`

Returns { id, name, phone, image }Returns \`{ id, name, phone, image }\`. imageReturns \`{ id, name, phone, image }\`. \`image\` is an HTTPS URL or nullReturns \`{ id, name, phone, image }\`. \`image\` is an HTTPS URL or \`null\`.

### PUT \`/profile\` (JSON, image per \*\*0.6\*\*)

| **Key**              | **Type (request)**                 | **Type (response)**                      |
|----------------------|------------------------------------|------------------------------------------|
| name\`name\`         | string                             | string                                   |
| phone\`phone\`       | string                             | string                                   |
| password\`password\` | string, optional                   | never returned                           |
| image\`image\`       | FileUpload\`FileUpload\`, optional | URL string or nullURL string or \`null\` |

Omit imageOmit \`image\` or send nullOmit \`image\` or send \`null\` to keep the current photo. Response: the updated profile.

## 4.4 Logout

### POST \`/logout\`

No body. Invalidates the token. Response: { "message": "success", "data": {} }No body. Invalidates the token. Response: \`{ "message": "success", "data": {} }\`.

## 4.5 Children

### GET \`/children\`

The children linked to this parent.

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "s1",  
> "name": "Ahmed",  
> "studentCode": "STU-0001",  
> "image": "https://.../s1.png",  
> "grade": "3",  
> "classroom": "A",  
> "organizationName": "Future School",  
> "organizationNameAr": "مدرسة المستقبل",  
> "pickupPointId": "p3"  
> }  
> \]  
> }

grade\`grade\`, classroom\`grade\`, \`classroom\`, organizationName\`grade\`, \`classroom\`, \`organizationName\`, organizationNameAr\`grade\`, \`classroom\`, \`organizationName\`, \`organizationNameAr\`, and pickupPointId\`grade\`, \`classroom\`, \`organizationName\`, \`organizationNameAr\`, and \`pickupPointId\` reflect the student's current organization. They are null\`grade\`, \`classroom\`, \`organizationName\`, \`organizationNameAr\`, and \`pickupPointId\` reflect the student's current organization. They are \`null\` when the student is not in an organization. pickupPointId\`grade\`, \`classroom\`, \`organizationName\`, \`organizationNameAr\`, and \`pickupPointId\` reflect the student's current organization. They are \`null\` when the student is not in an organization. \`pickupPointId\` is the stop on today's trip, or null\`grade\`, \`classroom\`, \`organizationName\`, \`organizationNameAr\`, and \`pickupPointId\` reflect the student's current organization. They are \`null\` when the student is not in an organization. \`pickupPointId\` is the stop on today's trip, or \`null\` when the student has no trip today.

### POST \`/children\`

Adds more children after sign up.

> { "studentCodes": \["STU-0003"\] }

At least one code. An unknown code returns 400. A code already linked to this parent returns 409. Response: the full children list, same as GET /childrenAt least one code. An unknown code returns 400. A code already linked to this parent returns 409. Response: the full children list, same as GET \`/children\`.

### DELETE \`/children/{studentId}\`

Unlinks that child from this parent. It does not delete the student and does not change studentCodeUnlinks that child from this parent. It does not delete the student and does not change \`studentCode\`. Response: { "message": "success", "data": {} }Unlinks that child from this parent. It does not delete the student and does not change \`studentCode\`. Response: \`{ "message": "success", "data": {} }\`. 404 if that student is not linked to this parent.

## 4.6 Home

### GET \`/home\`

One entry per linked child. Each entry includes today's trips and every pickup point on that trip, with the status the driver has checked.

> {  
> "message": "success",  
> "data": {  
> "children": \[  
> {  
> "id": "s1",  
> "name": "Ahmed",  
> "studentCode": "STU-0001",  
> "image": "https://.../s1.png",  
> "trips": \[  
> {  
> "id": "t1",  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "rideType": "morning",  
> "date": "2026-12-01",  
> "startTime": "07:00",  
> "status": "inProgress",  
> "studentPickupPointId": "p3",  
> "currentPickupPointId": "p2",  
> "pickupPoints": \[  
> {  
> "id": "p1",  
> "pickupPointName": "Gate 3",  
> "pickupPointNameAr": "البوابة 3",  
> "order": 1,  
> "status": "completed",  
> "isStudentStop": false,  
> "arrivedAt": "2026-12-01T05:10:00Z",  
> "completedAt": "2026-12-01T05:14:00Z"  
> },  
> {  
> "id": "p2",  
> "pickupPointName": "Gate 5",  
> "pickupPointNameAr": "البوابة 5",  
> "order": 2,  
> "status": "arrived",  
> "isStudentStop": false,  
> "arrivedAt": "2026-12-01T05:22:00Z",  
> "completedAt": null  
> },  
> {  
> "id": "p3",  
> "pickupPointName": "Main Street",  
> "pickupPointNameAr": "الشارع الرئيسي",  
> "order": 3,  
> "status": "pending",  
> "isStudentStop": true,  
> "arrivedAt": null,  
> "completedAt": null  
> }  
> \]  
> }  
> \]  
> }  
> \]  
> }  
> }

- trips\`trips\` contains today's trips for that child. Morning and afternoon are separate items. It is \[\]\`trips\` contains today's trips for that child. Morning and afternoon are separate items. It is \`\[\]\` when the child has no trip today.

- isStudentStop\`isStudentStop\` is true only for the pickup point that child is assigned to.

- status\`status\` uses pending\`status\` uses \`pending\`, approaching\`status\` uses \`pending\`, \`approaching\`, arrived\`status\` uses \`pending\`, \`approaching\`, \`arrived\`, and completed\`status\` uses \`pending\`, \`approaching\`, \`arrived\`, and \`completed\`. It changes when the driver checks the stop in Part 3.

- The parent cannot start a trip, check a stop, or edit a student.

## 4.7 Notifications

### GET \`/notifications\`

Newest first. Query: studentIdNewest first. Query: \`studentId\` (optional), pageNewest first. Query: \`studentId\` (optional), \`page\`, limitNewest first. Query: \`studentId\` (optional), \`page\`, \`limit\`.

> {  
> "message": "success",  
> "data": {  
> "items": \[  
> {  
> "id": "pn1",  
> "alertType": "driverComing",  
> "studentId": "s1",  
> "studentName": "Ahmed",  
> "tripId": "t1",  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "pickupPointId": "p2",  
> "pickupPointName": "Gate 5",  
> "pickupPointNameAr": "البوابة 5",  
> "order": 2,  
> "createdAt": "2026-12-01T05:22:00Z"  
> }  
> \],  
> "pagination": { "page": 1, "limit": 20, "total": 4, "totalPages": 1 }  
> }  
> }

The server creates these when the driver checks a stop or starts the trip. Only parents linked to a student on that trip receive them.

| **alertType\`alertType\`**   | **When**                                                                                                                                                                                                                                                         | **Meaning for the parent**                                         |
|------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------|
| driverComing\`driverComing\` | The driver marks **arrived**The driver marks \*\*arrived\*\* at the pickup point immediately before the child's stop (orderThe driver marks \*\*arrived\*\* at the pickup point immediately before the child's stop (\`order\` = the child's stop order minus 1) | The bus is at the previous stop and is coming to the child's stop  |
| driverComing\`driverComing\` | The trip starts, and the child's stop is orderThe trip starts, and the child's stop is \`order\` 1 (there is no previous stop)                                                                                                                                   | The bus is on the way to the child's stop                          |
| arrived\`arrived\`           | The driver marks **arrived**The driver marks \*\*arrived\*\* at the child's own pickup point                                                                                                                                                                     | The bus is now at the child's pickup point                         |
| stopUpdated\`stopUpdated\`   | The driver marks arrived or complete on any other stop of the same trip                                                                                                                                                                                          | The track moved. The home screen shows the new status of that stop |

On a driverComingOn a \`driverComing\` notification, pickupPointIdOn a \`driverComing\` notification, \`pickupPointId\` is the stop the bus is at (the previous stop). When the child is on the first stop and the trip has just started, pickupPointIdOn a \`driverComing\` notification, \`pickupPointId\` is the stop the bus is at (the previous stop). When the child is on the first stop and the trip has just started, \`pickupPointId\` is the child's stop.

A parent with several children gets a separate notification per child, because each child can be assigned to a different stop.

# Final Decisions and Pending Items

## Confirmed in the meeting

3.  **Paths**\*\*Paths\*\*: PUT and DELETE use /x/{id}\*\*Paths\*\*: PUT and DELETE use \`/x/{id}\` everywhere. {id}\*\*Paths\*\*: PUT and DELETE use \`/x/{id}\` everywhere. \`{id}\` is a string.

4.  **Settings**\*\*Settings\*\* is a single record with no {id}\*\*Settings\*\* is a single record with no \`{id}\`. DELETE resets it to defaults.

5.  **Zones**\*\*Zones\*\* use an explicit zoneType\*\*Zones\*\* use an explicit \`zoneType\` field (circle\*\*Zones\*\* use an explicit \`zoneType\` field (\`circle\` or polygon\*\*Zones\*\* use an explicit \`zoneType\` field (\`circle\` or \`polygon\`).

6.  **Trip statuses**\*\*Trip statuses\*\*: notStarted\*\*Trip statuses\*\*: \`notStarted\`, inProgress\*\*Trip statuses\*\*: \`notStarted\`, \`inProgress\`, finished\*\*Trip statuses\*\*: \`notStarted\`, \`inProgress\`, \`finished\`, canceled\*\*Trip statuses\*\*: \`notStarted\`, \`inProgress\`, \`finished\`, \`canceled\`.

7.  **Trip \`startTime\`**\*\*Trip \`startTime\`\*\* (HH:mm\*\*Trip \`startTime\`\*\* (\`HH:mm\`) is included.

8.  **Invoice \`paidStatus\`**\*\*Invoice \`paidStatus\`\*\*: paid\*\*Invoice \`paidStatus\`\*\*: \`paid\` or unpaid\*\*Invoice \`paidStatus\`\*\*: \`paid\` or \`unpaid\` only. generate-invoice\*\*Invoice \`paidStatus\`\*\*: \`paid\` or \`unpaid\` only. \`generate-invoice\` is a **POST**\*\*Invoice \`paidStatus\`\*\*: \`paid\` or \`unpaid\` only. \`generate-invoice\` is a \*\*POST\*\*.

9.  **Permission actions**\*\*Permission actions\*\*: view\*\*Permission actions\*\*: \`view\`, create\*\*Permission actions\*\*: \`view\`, \`create\`, update\*\*Permission actions\*\*: \`view\`, \`create\`, \`update\`, delete\*\*Permission actions\*\*: \`view\`, \`create\`, \`update\`, \`delete\`.

10. **Org \`/role/permissions\`**\*\*Org \`/role/permissions\`\*\* is a separate, smaller list for organization features only.

11. **Mobile app**\*\*Mobile app\*\*: drivers and coordinators both log in on /api/drivers\*\*Mobile app\*\*: drivers and coordinators both log in on \`/api/drivers\` with phone and password. A trip has both a driver and a coordinator. Both see the trip and either can start or end it.

12. **Mobile profile PUT**\*\*Mobile profile PUT\*\* editable fields: name\*\*Mobile profile PUT\*\* editable fields: \`name\`, phone\*\*Mobile profile PUT\*\* editable fields: \`name\`, \`phone\`, password\*\*Mobile profile PUT\*\* editable fields: \`name\`, \`phone\`, \`password\`, image\*\*Mobile profile PUT\*\* editable fields: \`name\`, \`phone\`, \`password\`, \`image\`.

13. **Dates**\*\*Dates\*\*: cuttingDate\*\*Dates\*\*: \`cuttingDate\` and collectDate\*\*Dates\*\*: \`cuttingDate\` and \`collectDate\` are full dates (YYYY-MM-DD\*\*Dates\*\*: \`cuttingDate\` and \`collectDate\` are full dates (\`YYYY-MM-DD\`). dueDuration\*\*Dates\*\*: \`cuttingDate\` and \`collectDate\` are full dates (\`YYYY-MM-DD\`). \`dueDuration\` is a number of days.

14. **Files**\*\*Files\*\*: Base64 FileUpload\*\*Files\*\*: Base64 \`FileUpload\` in JSON on POST and PUT. Public HTTPS URLs on all responses.

15. **Language**\*\*Language\*\*: API messages (message\*\*Language\*\*: API messages (\`message\`, errors\*\*Language\*\*: API messages (\`message\`, \`errors\`) are English only and there is no Accept-Language\*\*Language\*\*: API messages (\`message\`, \`errors\`) are English only and there is no \`Accept-Language\` header. Data names are bilingual through the Ar\*\*Language\*\*: API messages (\`message\`, \`errors\`) are English only and there is no \`Accept-Language\` header. Data names are bilingual through the \`Ar\` keys (14).

16. **Arabic names**\*\*Arabic names\*\*: every display name has an Ar\*\*Arabic names\*\*: every display name has an \`Ar\` twin key (name\*\*Arabic names\*\*: every display name has an \`Ar\` twin key (\`name\` / nameAr\*\*Arabic names\*\*: every display name has an \`Ar\` twin key (\`name\` / \`nameAr\`, and so on). See 0.9.

17. **Lists**\*\*Lists\*\* use the filters and pagination defined in 0.4.

18. **Typos fixed from the notes**\*\*Typos fixed from the notes\*\*: permissons\*\*Typos fixed from the notes\*\*: \`permissons\` to permissions\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, vehicelsNum\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to vehiclesNum\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, vehicels\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, \`vehicels\` to vehicles\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, \`vehicels\` to \`vehicles\`, inprogress\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, \`vehicels\` to \`vehicles\`, \`inprogress\` to inProgress\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, \`vehicels\` to \`vehicles\`, \`inprogress\` to \`inProgress\`, Respone\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, \`vehicels\` to \`vehicles\`, \`inprogress\` to \`inProgress\`, \`Respone\` to Response\*\*Typos fixed from the notes\*\*: \`permissons\` to \`permissions\`, \`vehicelsNum\` to \`vehiclesNum\`, \`vehicels\` to \`vehicles\`, \`inprogress\` to \`inProgress\`, \`Respone\` to \`Response\`.

19. **Pickup point tracking**\*\*Pickup point tracking\*\*: order\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (pending\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (\`pending\`, approaching\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (\`pending\`, \`approaching\`, arrived\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (\`pending\`, \`approaching\`, \`arrived\`, completed\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (\`pending\`, \`approaching\`, \`arrived\`, \`completed\`). An approaching\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (\`pending\`, \`approaching\`, \`arrived\`, \`completed\`). An \`approaching\` alert fires when the bus is one stop away, and an arrived\*\*Pickup point tracking\*\*: \`order\` is the track sequence. Each stop has a status (\`pending\`, \`approaching\`, \`arrived\`, \`completed\`). An \`approaching\` alert fires when the bus is one stop away, and an \`arrived\` alert fires when the bus is at the stop. See 2.15 and 3.5.

20. **Student identity**\*\*Student identity\*\*: studentCode\*\*Student identity\*\*: \`studentCode\` and the personal data are created once and stay the same when the student changes organization. The new organization chooses the existing student and sets grade, classroom, and zone. Only one organization has the student at a time.

21. **Parent app**\*\*Parent app\*\*: sign up and sign in with phone and password. The parent links children by one or more student codes. The home screen shows each child's stops and their live status. driverComing\*\*Parent app\*\*: sign up and sign in with phone and password. The parent links children by one or more student codes. The home screen shows each child's stops and their live status. \`driverComing\` fires when the bus is at the stop before the child's stop. arrived\*\*Parent app\*\*: sign up and sign in with phone and password. The parent links children by one or more student codes. The home screen shows each child's stops and their live status. \`driverComing\` fires when the bus is at the stop before the child's stop. \`arrived\` fires when the bus is at the child's stop. stopUpdated\*\*Parent app\*\*: sign up and sign in with phone and password. The parent links children by one or more student codes. The home screen shows each child's stops and their live status. \`driverComing\` fires when the bus is at the stop before the child's stop. \`arrived\` fires when the bus is at the child's stop. \`stopUpdated\` fires for every other driver check on that trip.

## Pending

None. All items are decided.
