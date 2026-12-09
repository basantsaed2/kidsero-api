*Version 1.4 is added at the end of this document. Creating an organization now requires a school plan. Parent plan payment no longer uses paymentReference. It uses a manual receipt or a gateway integration.*

*Version 1.3 is added at the end of this document. Three rules in the earlier pages are replaced: a student who already belongs to a school moves only after the parent accepts, a morning stop cannot be left before the boarding list is sent, and an afternoon trip starts with the list of students the driver is taking home.*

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

# KIDSERO API CONTRACT (v1.3)

Version 1.3 adds financial departments, student wallets, parent plans, live tracking, trip attendance, and parent approval for a school transfer. Everything in v1.2 still applies, except the three replacements below.

## Replacements of v1.2

22. **Transfer.** POST /students/add-existing no longer moves a student who already belongs to another organization. It creates a transfer request. The student moves only after a linked parent accepts it.

23. **Morning trips.** The driver cannot leave a pickup point until the list of students who got on the bus at that stop is sent. Students on that stop who are not in the list are absent, and the parent sees the absence.

24. **Afternoon trips.** Starting the trip requires the list of students the driver is taking home from the school. A separate call marks each of those students as arrived home.

## 0.10 Added conventions

### Base URL

| **App**                         | **Base path**  |
|---------------------------------|----------------|
| Financial department mobile app | /api/financial |

### New enums

| **Enum**                  | **Values**                                           |
|---------------------------|------------------------------------------------------|
| payoutStatus              | pending, approved, rejected                          |
| transferStatus            | pending, accepted, rejected, canceled                |
| attendanceStatus          | boarded, absent, toBeDropped, arrivedHome, notRiding |
| walletTransactionType     | charge, purchase                                     |
| departmentTransactionType | sale, payoutHold, payoutRejected                     |
| parentAlertType (added)   | absent, arrivedHome, transferRequest                 |

### Money

Every amount is a number with up to 2 decimal places, greater than or equal to 0. A charge, a price, and a payout amount must be greater than 0.

### Pro plan gate

A parent plan has includesFinancial and includesTracking.

The calling parent needs an **active** subscription with includesFinancial for: charging a wallet, listing departments and products, blocking a category or product, and reading purchase history. Otherwise the response is **403** with message Pro plan required.

Bracelet payment is called by the financial department, not by the parent. It is allowed only when **at least one parent linked to that student** has an active subscription with includesFinancial. Otherwise **403** Pro plan required.

Live location and live trip-status socket events are sent to a parent only when that parent has an active subscription with includesTracking. The organization dashboard receives those events without a parent subscription.

Absence, arrived-home, and transfer requests are not part of the pro plan. They are always available to a linked parent.

### Socket.IO

Socket.IO runs on the same host as the API, path /socket.io.

The client connects with the same access token:

> { "auth": { "token": "\<bearer token\>" } }

The server joins the socket to one room from the token:

| **Token**             | **Room**                                              |
|-----------------------|-------------------------------------------------------|
| Organization user     | organization:{organizationId}                         |
| Parent                | parent:{parentId}                                     |
| Driver or coordinator | no room until a location event is accepted for a trip |

**Driver sends** location:update while the trip is inProgress:

> { "tripId": "t1", "lat": 30.0561, "lng": 31.3301 }

The server checks that this driver or coordinator is assigned to that trip. The acknowledgement is { "ok": true } or { "ok": false, "message": "..." }. The driver app sends this whenever the device location changes during the trip.

**Server sends** trip:location to the organization room, and to each parent of a student on that trip who has tracking:

> { "tripId": "t1", "lat": 30.0561, "lng": 31.3301, "recordedAt": "2026-12-07T05:21:00Z" }

**Server sends** trip:status after a successful trip start, trip end, pickup arrive, pickup complete, morning boarding save, or arrived-home save:

> {  
> "tripId": "t1",  
> "tripStatus": "inProgress",  
> "currentPickupPointId": "p2",  
> "pickupPointId": "p2",  
> "pickupPointStatus": "arrived"  
> }

pickupPointId and pickupPointStatus are null when the event is not about one stop (trip start of an afternoon trip, or trip end).

The organization tracking screen uses trip:location to move the bus and trip:status to refresh the stop list. It does not need to poll for those two changes.

**Server sends** these to the parent room even without a pro plan:

| **Event**          | **Payload**                                                 | **When**                                                                               |
|--------------------|-------------------------------------------------------------|----------------------------------------------------------------------------------------|
| student:attendance | { "studentId", "tripId", "rideType", "status", "markedAt" } | A boarding list, an afternoon start list, or an arrived-home call changes that student |
| transfer:request   | the transfer request object from 2.16                       | A school asks to take this parent's child                                              |

# PART 5: SUPER ADMIN ADDITIONS (\`/api/superadmin\`)

## 5.1 Dashboard count

GET /dashboard summary gains one key:

> "parentsNum": 40

The other summary keys are unchanged.

## 5.2 Parents

### GET \`/parents\`

Query: page, limit, search (name or phone), hasActivePlan (true or false).

> {  
> "message": "success",  
> "data": {  
> "items": \[  
> {  
> "id": "pr1",  
> "name": "Hassan",  
> "phone": "+201222222222",  
> "image": null,  
> "children": \[  
> {  
> "id": "s1",  
> "name": "Ahmed",  
> "studentCode": "STU-0001",  
> "organizationName": "Future School",  
> "organizationNameAr": "مدرسة المستقبل"  
> }  
> \],  
> "subscription": {  
> "parentPlanId": "pp1",  
> "planName": "Pro",  
> "planNameAr": "برو",  
> "status": "active",  
> "startDate": "2026-12-01",  
> "endDate": "2026-12-31",  
> "includesFinancial": true,  
> "includesTracking": true  
> }  
> }  
> \],  
> "pagination": { "page": 1, "limit": 20, "total": 40, "totalPages": 2 }  
> }  
> }

subscription is null when the parent has no active plan. This list is read-only. The super admin does not create parent accounts.

## 5.3 Parent plans

### Resource \`/parent-plans\`

Request:

> {  
> "name": "Pro",  
> "nameAr": "برو",  
> "description": "Wallet, purchase control, and live bus tracking",  
> "descriptionAr": "المحفظة والتحكم في المشتريات وتتبع الحافلة",  
> "price": 100,  
> "durationDays": 30,  
> "includesFinancial": true,  
> "includesTracking": true,  
> "status": "active"  
> }

Response: the same keys plus id.

| **Key**                    | **Type**           | **Required** | **Notes**                                                |
|----------------------------|--------------------|--------------|----------------------------------------------------------|
| name, nameAr               | string             | yes          |                                                          |
| description, descriptionAr | string             | yes          |                                                          |
| price                      | number             | yes          | Greater than 0                                           |
| durationDays               | integer            | yes          | Greater than 0                                           |
| includesFinancial          | boolean            | yes          | Wallet, products, blocks, purchase history, bracelet pay |
| includesTracking           | boolean            | yes          | Live location and live trip status for the parent        |
| status                     | active or inActive | yes          | Parents only see active plans                            |

Methods: GET, GET /{id}, POST, PUT /{id}, DELETE /{id}.

DELETE returns **409** if any parent has an active subscription on this plan.

## 5.4 Payout requests

### GET \`/payouts\`

Query: page, limit, status (pending, approved, rejected), organizationId.

> {  
> "id": "py1",  
> "amount": 500,  
> "status": "pending",  
> "requestedBy": "organization",  
> "note": "Week 1",  
> "financialDepartment": {  
> "id": "fd1",  
> "name": "School Supermarket",  
> "nameAr": "سوبر ماركت المدرسة",  
> "isOutsource": false  
> },  
> "organization": {  
> "id": "o1",  
> "name": "Future School",  
> "nameAr": "مدرسة المستقبل"  
> },  
> "createdAt": "2026-12-07T10:00:00Z",  
> "decidedAt": null,  
> "rejectReason": null  
> }

requestedBy is department when the department is outsource, and organization when it is not.

### POST \`/payouts/{id}/approve\`

No body. Status becomes approved. The amount stays out of the department available balance. **409** if the status is not pending.

### POST \`/payouts/{id}/reject\`

> { "reason": "Amount does not match the sales report" }

reason is required. Status becomes rejected. The amount returns to the department available balance. **409** if the status is not pending.

# PART 6: ORGANIZATION ADDITIONS (\`/api/organization\`)

## 6.1 Financial departments

The organization creates the department account. The department user then works in the financial mobile app. Categories, products, and sales are not managed from this panel.

### Resource \`/financial-departments\`

Request (JSON, logo per 0.6):

| **Key**     | **Type (request)** | **Type (response)** | **Required**                      |
|-------------|--------------------|---------------------|-----------------------------------|
| name        | string             | string              | yes                               |
| nameAr      | string             | string              | yes                               |
| phone       | string             | string              | yes, unique, used to sign in      |
| password    | string             | never returned      | yes on create, optional on update |
| isOutsource | boolean            | boolean             | yes                               |
| logo        | FileUpload         | URL or null         | no                                |

Response also includes id and:

> "wallet": { "availableBalance": 0, "pendingPayout": 0 }

isOutsource true: this department sends payout requests itself to the super admin.

isOutsource false: only the organization can send a payout request for this department. The department app cannot.

PUT may change isOutsource only when this department has no pending payout. Otherwise **409**.

Methods: GET, GET /{id}, POST, PUT /{id}, DELETE /{id}.

DELETE returns **409** if the department has products, a balance above 0, or a pending payout.

### POST \`/financial-departments/{id}/payouts\`

Used only when isOutsource is **false**.

> { "amount": 500, "note": "Week 1" }

| **Key** | **Type** | **Required**                                                   |
|---------|----------|----------------------------------------------------------------|
| amount  | number   | yes, greater than 0 and less than or equal to availableBalance |
| note    | string   | no                                                             |

The amount moves from availableBalance to pendingPayout, and a pending payout is created with requestedBy = organization. **403** if the department is outsource. **400** if the amount is above the available balance.

### GET \`/financial-departments/{id}/payouts\`

Query: page, limit, status. Same payout object as 5.4, limited to this department.

## 6.2 Student bracelet and wallet

Student create and update gain one field:

| **Key**       | **Type (request)** | **Type (response)** | **Required** |
|---------------|--------------------|---------------------|--------------|
| braceletNfcId | string             | string or null      | no           |

This is the NFC id programmed on the student's bracelet. It is unique across the platform. The organization sets it. The parent cannot change it.

Every student response also includes walletBalance (number). It starts at 0. Only a parent charge and a department sale change it. The organization cannot edit it.

## 6.3 Add existing student, with parent approval

GET /students/existing is unchanged.

POST /students/add-existing request is unchanged:

> {  
> "studentId": "s1",  
> "grade": "5",  
> "classroom": "A",  
> "zoneId": "z9"  
> }

**If the student is not in any organization,** the student is added immediately, as in v1.2. Response data is the student. HTTP 201.

**If the student is already in another organization,** the student does not move. The server creates a transfer request and sends transfer:request to every parent linked to that student.

> {  
> "message": "Transfer request sent to the parent",  
> "data": {  
> "id": "tr1",  
> "status": "pending",  
> "student": { "id": "s1", "name": "Ahmed", "studentCode": "STU-0001" },  
> "fromOrganization": { "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل" },  
> "toOrganization": { "id": "o2", "name": "Nile School", "nameAr": "مدرسة النيل" },  
> "grade": "5",  
> "classroom": "A",  
> "zoneId": "z9",  
> "createdAt": "2026-12-07T12:00:00Z",  
> "decidedAt": null  
> }  
> }

| **Case**                                                    | **Result**                                                                                                                                                                                       |
|-------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Student already in this organization                        | 409                                                                                                                                                                                              |
| Student is in another organization and has no linked parent | 409 No parent is linked to this student                                                                                                                                                          |
| A pending request already exists for this student           | 409                                                                                                                                                                                              |
| Parent accepts                                              | Student moves. Grade, classroom, and zone become the values in the request. The code, name, photo, parent phone, bracelet, and wallet balance stay. The previous organization loses the student. |
| Parent rejects                                              | Student stays in the previous organization.                                                                                                                                                      |
| Organization cancels                                        | Status becomes canceled. Student stays.                                                                                                                                                          |

### GET \`/student-transfers\`

Query: page, limit, status. Returns the transfer requests **to this organization**.

### DELETE \`/student-transfers/{id}\`

Cancels a pending request created by this organization. **409** if it is no longer pending.

# PART 7: DRIVER ATTENDANCE (\`/api/drivers\`)

Pickup arrive, pickup complete, and the stop order rules in 3.5 stay as they are. This part adds who got on the bus and who arrived home.

## 7.1 Morning trip

A morning trip still starts with POST /trip/start and body { "tripId": "t1" } only. Do not send studentIds.

### POST \`/trip/pickup-point/boarding\`

Called after arrive, before complete, for the current stop. Morning trips only.

> {  
> "tripId": "t1",  
> "pickupPointId": "p1",  
> "studentIds": \["s1"\]  
> }

studentIds is the students from **this stop** who got on the bus. It may be empty when nobody from this stop got on. Every id must be a student assigned to this pickup point on this trip. Anyone assigned to this stop and missing from the list is absent.

> {  
> "message": "success",  
> "data": {  
> "tripId": "t1",  
> "pickupPointId": "p1",  
> "boarded": \[{ "id": "s1", "name": "Ahmed" }\],  
> "absent": \[{ "id": "s2", "name": "Mona" }\]  
> }  
> }

Each absent student produces a parent notification absent and a student:attendance socket event. Each boarded student produces student:attendance with status boarded.

POST /trip/pickup-point/complete on a **morning** trip returns **409** Boarding list is required until this call has succeeded for that stop. **409** if the trip is afternoon, if the stop is not the current arrived stop, or if the trip is not inProgress.

Sending the list again before complete replaces the previous list for that stop.

## 7.2 Afternoon trip

### POST \`/trip/start\`

> {  
> "tripId": "t1",  
> "studentIds": \["s1", "s3"\]  
> }

studentIds is required on an afternoon trip. It is the list of students the driver is taking home from the school, and it must be a subset of the students on the trip.

| **Student**                     | **Status**  |
|---------------------------------|-------------|
| In studentIds                   | toBeDropped |
| On the trip but not in the list | notRiding   |

Parents of both groups receive student:attendance. Parents of notRiding students also receive a notification with alertType absent.

The rest of start is unchanged: the trip becomes inProgress, and the first stop becomes approaching.

**400** if studentIds is missing on an afternoon trip. **400** if studentIds is sent on a morning trip.

### POST \`/trip/students/arrived-home\`

Afternoon only. Called when one or more of the students on the bus have arrived home. It can be called more than once.

> {  
> "tripId": "t1",  
> "studentIds": \["s1"\]  
> }

Every id must currently be toBeDropped. Those students become arrivedHome. Each one notifies the parent with alertType arrivedHome and a student:attendance event.

> {  
> "message": "success",  
> "data": {  
> "tripId": "t1",  
> "arrivedHome": \[{ "id": "s1", "name": "Ahmed", "markedAt": "2026-12-07T14:10:00Z" }\]  
> }  
> }

**409** on a morning trip, if a student is not toBeDropped, or if the trip is not inProgress.

Ending the trip does **not** require every student to be arrivedHome. Students still toBeDropped stay in that status.

# PART 8: FINANCIAL DEPARTMENT APP (\`/api/financial\`)

The person created in 6.1 signs in here. All data is limited to that one department.

## 8.1 Login and profile

### POST \`/login\`

> { "phone": "+201000000001", "password": "123456" }
>
> {  
> "message": "success",  
> "data": {  
> "user": {  
> "id": "fd1",  
> "name": "School Supermarket",  
> "nameAr": "سوبر ماركت المدرسة",  
> "phone": "+201000000001",  
> "logo": null,  
> "isOutsource": false,  
> "organization": { "id": "o1", "name": "Future School", "nameAr": "مدرسة المستقبل" }  
> },  
> "token": "eyJhbGciOi..."  
> }  
> }

### POST \`/logout\`

No body. Invalidates the token.

### GET \`/profile\`

The same user object as login.

### PUT \`/profile\`

Editable: name, nameAr, phone, password (optional), logo (optional FileUpload). isOutsource is not editable here. The organization owns that flag.

## 8.2 Dashboard

### GET \`/dashboard\`

Query: startDate, endDate. Both required.

> {  
> "message": "success",  
> "data": {  
> "salesTotal": 1500,  
> "ordersCount": 40,  
> "availableBalance": 800,  
> "pendingPayout": 200,  
> "productsCount": 25,  
> "categoriesCount": 4  
> }  
> }

salesTotal and ordersCount are for the date range. The wallet numbers are the current balances, not limited to the range.

## 8.3 Categories

### Resource \`/categories\`

Request: { "name": "Drinks", "nameAr": "مشروبات" }

Response: the same keys plus id.

Methods: GET, GET /{id}, POST, PUT /{id}, DELETE /{id}.

DELETE returns **409** if any product still uses the category.

## 8.4 Products and variations

### Resource \`/products\`

Request (JSON, image per 0.6):

> {  
> "name": "Juice",  
> "nameAr": "عصير",  
> "categoryId": "cat1",  
> "isActive": true,  
> "image": null,  
> "variations": \[  
> { "id": "var1", "name": "Small", "nameAr": "صغير", "price": 10, "isActive": true },  
> { "name": "Large", "nameAr": "كبير", "price": 15, "isActive": true }  
> \]  
> }

| **Key**                     | **Type**                                 | **Required** |
|-----------------------------|------------------------------------------|--------------|
| name, nameAr                | string                                   | yes          |
| categoryId                  | string                                   | yes          |
| isActive                    | boolean                                  | yes          |
| image                       | FileUpload on write, URL or null on read | no           |
| variations                  | array, at least one                      | yes          |
| variations\[\].name, nameAr | string                                   | yes          |
| variations\[\].price        | number greater than 0                    | yes          |
| variations\[\].isActive     | boolean                                  | yes          |

The price is on the variation, not on the product. There is no product without a variation.

On PUT, a variation that includes id is updated. A variation without id is created. A variation that is omitted is deleted. DELETE of a variation that was already sold returns **409**; set isActive to false instead.

Response adds id on the product and on each variation, plus categoryName and categoryNameAr. image is a URL or null.

Methods: GET (filters categoryId, isActive), GET /{id}, POST, PUT /{id}, DELETE /{id}.

DELETE of a product that was already sold returns **409**. Set isActive to false instead.

## 8.5 Pay with the bracelet

### POST \`/pay\`

> {  
> "braceletNfcId": "NFC-00128",  
> "items": \[  
> { "productId": "prod1", "variationId": "var1", "quantity": 2 }  
> \]  
> }

| **Rule**                                                                | **Result**               |
|-------------------------------------------------------------------------|--------------------------|
| Bracelet not found, or the student is not in this organization          | 404                      |
| No linked parent has an active financial plan                           | 403 Pro plan required    |
| The product, its variation, or its category is blocked for this student | 403 Purchase blocked     |
| The variation is inactive or not part of the product                    | 400                      |
| Total is greater than walletBalance                                     | 400 Insufficient balance |
| quantity is less than 1, or items is empty                              | 400                      |

Total is the sum of variation.price times quantity. The student wallet decreases by the total. The department availableBalance increases by the total.

> {  
> "message": "success",  
> "data": {  
> "id": "pu1",  
> "student": { "id": "s1", "name": "Ahmed", "studentCode": "STU-0001" },  
> "items": \[  
> {  
> "productId": "prod1",  
> "productName": "Juice",  
> "productNameAr": "عصير",  
> "variationId": "var1",  
> "variationName": "Small",  
> "variationNameAr": "صغير",  
> "quantity": 2,  
> "unitPrice": 10,  
> "lineTotal": 20  
> }  
> \],  
> "total": 20,  
> "studentWalletBalance": 30,  
> "createdAt": "2026-12-07T11:05:00Z"  
> }  
> }

## 8.6 Wallet and payout

### GET \`/wallet\`

> {  
> "message": "success",  
> "data": { "availableBalance": 800, "pendingPayout": 200 }  
> }

### GET \`/wallet/transactions\`

Query: page, limit, startDate, endDate.

> {  
> "id": "dt1",  
> "type": "sale",  
> "amount": 20,  
> "referenceId": "pu1",  
> "createdAt": "2026-12-07T11:05:00Z"  
> }

type is sale, payoutHold, or payoutRejected. payoutHold is a negative movement into a pending payout. payoutRejected is the amount coming back.

### POST \`/payouts\`

Same body as 6.1: { "amount": 500, "note": "Week 1" }.

Allowed only when isOutsource is **true**. The request goes directly to the super admin. **403** when isOutsource is false, with message The organization requests payouts for this department.

The amount moves from availableBalance to pendingPayout.

### GET \`/payouts\`

Query: page, limit, status. This department's payouts only. Same object as 5.4.

## 8.7 Reports

### GET \`/reports\`

Query: startDate, endDate. Both required.

> {  
> "message": "success",  
> "data": {  
> "totalSales": 1500,  
> "ordersCount": 40,  
> "byCategory": \[  
> { "categoryId": "cat1", "name": "Drinks", "nameAr": "مشروبات", "quantity": 30, "total": 400 }  
> \],  
> "byProduct": \[  
> {  
> "productId": "prod1",  
> "name": "Juice",  
> "nameAr": "عصير",  
> "variationId": "var1",  
> "variationName": "Small",  
> "variationNameAr": "صغير",  
> "quantity": 20,  
> "total": 200  
> }  
> \]  
> }  
> }

# PART 9: PARENT ADDITIONS (\`/api/parents\`)

## 9.1 Plans and subscription

### GET \`/parent-plans\`

No pro check. Returns active plans only.

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "pp1",  
> "name": "Pro",  
> "nameAr": "برو",  
> "description": "Wallet, purchase control, and live bus tracking",  
> "descriptionAr": "المحفظة والتحكم في المشتريات وتتبع الحافلة",  
> "price": 100,  
> "durationDays": 30,  
> "includesFinancial": true,  
> "includesTracking": true  
> }  
> \]  
> }

### POST \`/subscribe\`

The parent app completes payment first, then calls this with the receipt id.

> { "parentPlanId": "pp1", "paymentReference": "receipt-88421" }

| **Key**          | **Type** | **Required**                         |
|------------------|----------|--------------------------------------|
| parentPlanId     | string   | yes, an active plan                  |
| paymentReference | string   | yes, the receipt id from the payment |

> {  
> "message": "success",  
> "data": {  
> "id": "sub1",  
> "parentPlanId": "pp1",  
> "planName": "Pro",  
> "planNameAr": "برو",  
> "price": 100,  
> "paymentReference": "receipt-88421",  
> "status": "active",  
> "includesFinancial": true,  
> "includesTracking": true,  
> "startDate": "2026-12-07",  
> "endDate": "2027-01-06"  
> }  
> }

endDate is startDate plus durationDays. **409** if this parent already has an active subscription. **404** if the plan is missing or inactive. The same paymentReference cannot be used twice (**409**).

### GET \`/subscription\`

Returns the object above, or data: null when there is no active subscription. An ended subscription is not returned here. The parent subscribes again after endDate.

## 9.2 Wallet charge

### GET \`/wallet\`

Query: studentId, required, and the student must be linked to this parent. Requires financial access.

> {  
> "message": "success",  
> "data": {  
> "studentId": "s1",  
> "studentName": "Ahmed",  
> "walletBalance": 50  
> }  
> }

### POST \`/wallet/charge\`

Requires financial access.

> {  
> "studentId": "s1",  
> "amount": 100,  
> "paymentReference": "receipt-99001"  
> }

The student must be linked to this parent. amount is greater than 0. paymentReference cannot be reused.

> {  
> "message": "success",  
> "data": {  
> "transactionId": "wt1",  
> "studentId": "s1",  
> "amount": 100,  
> "walletBalance": 150,  
> "createdAt": "2026-12-07T09:00:00Z"  
> }  
> }

### GET \`/wallet/transactions\`

Query: studentId (required), page, limit, startDate, endDate. Requires financial access.

> {  
> "id": "wt1",  
> "type": "charge",  
> "amount": 100,  
> "createdAt": "2026-12-07T09:00:00Z"  
> }

type is charge or purchase. A purchase amount is what left the wallet.

## 9.3 Department products

Requires financial access. The parent sees departments that belong to the current organization of a linked child.

### GET \`/departments\`

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "fd1",  
> "name": "School Supermarket",  
> "nameAr": "سوبر ماركت المدرسة",  
> "logo": "https://cdn.kidsero.com/storage/fd1.png",  
> "organizationId": "o1",  
> "organizationName": "Future School",  
> "organizationNameAr": "مدرسة المستقبل"  
> }  
> \]  
> }

### GET \`/departments/{id}/products\`

Query: studentId (required), categoryId (optional).

The parent must have that student linked, and the department must belong to that student's current organization. Otherwise **404**.

> {  
> "message": "success",  
> "data": \[  
> {  
> "id": "prod1",  
> "name": "Juice",  
> "nameAr": "عصير",  
> "image": null,  
> "categoryId": "cat1",  
> "categoryName": "Drinks",  
> "categoryNameAr": "مشروبات",  
> "isBlocked": false,  
> "variations": \[  
> {  
> "id": "var1",  
> "name": "Small",  
> "nameAr": "صغير",  
> "price": 10,  
> "isBlocked": false  
> }  
> \]  
> }  
> \]  
> }

Only active products and active variations are returned. isBlocked is true when the parent blocked that product, or blocked its category, for this student.

### GET \`/departments/{id}/categories\`

> {  
> "message": "success",  
> "data": \[  
> { "id": "cat1", "name": "Drinks", "nameAr": "مشروبات" }  
> \]  
> }

## 9.4 Purchase blocks

Requires financial access.

### POST \`/blocks\`

> { "studentId": "s1", "categoryId": "cat1", "productId": null }

Send **either** categoryId or productId, and the other as null. The student must be linked. The category or product must belong to a department of the student's current organization.

A category block stops every product in that category. A product block stops that product only.

Response:

> {  
> "id": "bl1",  
> "studentId": "s1",  
> "categoryId": "cat1",  
> "categoryName": "Drinks",  
> "categoryNameAr": "مشروبات",  
> "productId": null,  
> "productName": null,  
> "productNameAr": null  
> }

**409** if the same block already exists.

### GET \`/blocks\`

Query: studentId, required. Returns the array of block objects.

### DELETE \`/blocks/{id}\`

Removes that block. **404** if it is not owned by this parent. Response data is {}.

## 9.5 Purchase history

### GET \`/purchases\`

Query: studentId (required), page, limit, startDate, endDate. Requires financial access.

> {  
> "message": "success",  
> "data": {  
> "items": \[  
> {  
> "id": "pu1",  
> "studentId": "s1",  
> "studentName": "Ahmed",  
> "department": {  
> "id": "fd1",  
> "name": "School Supermarket",  
> "nameAr": "سوبر ماركت المدرسة"  
> },  
> "items": \[  
> {  
> "productName": "Juice",  
> "productNameAr": "عصير",  
> "variationName": "Small",  
> "variationNameAr": "صغير",  
> "quantity": 2,  
> "unitPrice": 10,  
> "lineTotal": 20  
> }  
> \],  
> "total": 20,  
> "createdAt": "2026-12-07T11:05:00Z"  
> }  
> \],  
> "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }  
> }  
> }

## 9.6 Attendance

No pro check. This is how the parent sees an absence or a drop-off.

### GET \`/attendance\`

Query: studentId (required), date (required).

> {  
> "message": "success",  
> "data": \[  
> {  
> "tripId": "t1",  
> "rideName": "Morning Route 1",  
> "rideNameAr": "رحلة الصباح 1",  
> "rideType": "morning",  
> "date": "2026-12-07",  
> "status": "absent",  
> "pickupPointId": "p1",  
> "pickupPointName": "Gate 3",  
> "pickupPointNameAr": "البوابة 3",  
> "markedAt": "2026-12-07T05:20:00Z"  
> }  
> \]  
> }

status is boarded, absent, toBeDropped, arrivedHome, or notRiding. The array is empty when the student has no attendance mark that day. One trip produces one row.

GET /home is unchanged, and each of today's trips gains attendanceStatus with the same values, or null when the driver has not marked this student yet.

## 9.7 Transfer requests

No pro check.

### GET \`/transfer-requests\`

Returns pending requests for students linked to this parent. Same object as 6.3.

### POST \`/transfer-requests/{id}/accept\`

No body. The student moves to the requesting organization, as described in 6.3. Response is the transfer request with status accepted and decidedAt set.

### POST \`/transfer-requests/{id}/reject\`

No body. The student stays. Response status is rejected.

Only a parent linked to that student can call these. If more than one parent is linked, the first decision stands. The other parent receives **409**. **409** if the request is not pending. **404** if it is not for one of this parent's children.

## 9.8 Notifications added

GET /notifications gains these alertType values. The object is the same shape as 4.7, and pickupPointId is null for a transfer.

| **alertType**   | **When**                                                                                                                                      |
|-----------------|-----------------------------------------------------------------------------------------------------------------------------------------------|
| absent          | Morning: the student was not in the boarding list for their stop. Afternoon: the student was not in the list the driver took from the school. |
| arrivedHome     | Afternoon: the driver marked this student as arrived home.                                                                                    |
| transferRequest | An organization asked to take this student. tripId is null. The id of the request is referenceId.                                             |

referenceId is added to every notification object. For a transfer it is the transfer request id. For the other types it is null unless noted.

## Decisions added in v1.3

25. **Financial department** is created by the organization, with isOutsource. Outsource departments request payouts themselves. Other departments do not. The organization requests those payouts. The super admin approves or rejects. Rejected money returns to the department balance.

26. **Student bracelet** braceletNfcId is set by the organization. The student wallet is charged by the parent and spent at the department.

27. **Parent pro plan** is required for wallet, product listing, purchase blocks, purchase history, bracelet payment, and for receiving live location and live trip status. Absence, drop-off, and transfer approval do not need the plan.

28. **Live tracking** uses Socket.IO events location:update, trip:location, and trip:status.

29. **Morning boarding list** is required before leaving a pickup point. Students left off the list are absent.

30. **Afternoon start list** is the students the driver is taking home. POST /trip/students/arrived-home marks who arrived home. Ending the trip does not wait for that mark.

31. **School transfer** of a student who already has an organization waits for a linked parent to accept or reject. A student with no organization is added immediately. A student with no linked parent cannot be transferred.

# KIDSERO API CONTRACT (v1.4)

Version 1.4 assigns a school plan when an organization is created, and adds payment methods for parent plans. Everything in v1.2 and v1.3 still applies, except the subscribe call in 9.1. paymentReference is no longer sent. Section 11.3 replaces it.

## 10. Organization plan

The plans here are the school plans in section 1.8 (/plan), not the parent plans in section 5.3.

### GET \`/plan/select\`

Used by the add-organization and edit-organization screens. It does not return the full plan.

Query: none. Only plans with status implied active are returned. Plans in this API have no status field today, so every plan is returned. The list is not paginated.

> {  
> "message": "success",  
> "data": \[  
> { "id": "pl1", "name": "Basic", "nameAr": "الأساسية" }  
> \]  
> }

The only keys are id, name, and nameAr. Price, features, and limits are not included.

### Create and edit

POST /organization requires planId. PUT /organization/{id} may send planId to set the plan on an organization that has none, or to change the current plan.

| **Key** | **Type** | **Required**                      |
|---------|----------|-----------------------------------|
| planId  | string   | yes on create, optional on update |

planId must be an id from GET /plan/select. An unknown id returns **400**.

The organization response adds:

> "planId": "pl1",  
> "planName": "Basic",  
> "planNameAr": "الأساسية"

On an organization created before this version, these three are null until a plan is saved with PUT /organization/{id}.

Deleting a plan that is still assigned to an organization returns **409**.

## 11. Payment methods (\`/api/superadmin\`)

A payment method is how a parent pays for a parent plan. type is manual or integration.

### 11.1 Shared fields

| **Key**  | **Manual**          | **Integration**     | **Response** |
|----------|---------------------|---------------------|--------------|
| name     | required            | required            | returned     |
| nameAr   | required            | required            | returned     |
| logo     | optional FileUpload | optional FileUpload | URL or null  |
| type     | manual              | integration         | returned     |
| isActive | required boolean    | required boolean    | returned     |

Parents only see methods with isActive true.

type cannot be changed on PUT. Create a new method instead. A change attempt returns **400**.

### 11.2 Manual method

No gateway fields. Sending secretKey, publicKey, integrationId, hmac, callbackUrl, environment, or isDefault returns **400**.

> {  
> "name": "Bank transfer",  
> "nameAr": "تحويل بنكي",  
> "type": "manual",  
> "isActive": true,  
> "logo": null  
> }

The parent pays outside the app, uploads a receipt, and the super admin approves or rejects it. See 11.5.

### 11.3 Integration method

These fields match the gateway screen. All of them are required when type is integration.

| **Key**       | **Type**     | **Notes**                                                                                          |
|---------------|--------------|----------------------------------------------------------------------------------------------------|
| environment   | test or live | The screen value TEST is test. LIVE is live.                                                       |
| isActive      | boolean      | Inactive methods are hidden from parents                                                           |
| isDefault     | boolean      | Only one integration method can be the default. Saving true clears isDefault on every other method |
| secretKey     | string       | Write-only. Never returned after save                                                              |
| publicKey     | string       | Returned to the parent app so it can start the payment                                             |
| integrationId | string       | Gateway integration id                                                                             |
| hmac          | string       | Write-only. The server uses it to verify the gateway callback                                      |
| callbackUrl   | string       | Absolute URL the gateway calls with the payment result                                             |

> {  
> "name": "Card gateway",  
> "nameAr": "بوابة البطاقات",  
> "type": "integration",  
> "isActive": true,  
> "isDefault": true,  
> "environment": "test",  
> "logo": null,  
> "secretKey": "stored-on-the-server",  
> "publicKey": "pk_test_example",  
> "integrationId": "5966344",  
> "hmac": "stored-on-the-server",  
> "callbackUrl": "https://api.kidsero.com/api/payments/callback"  
> }

GET and the response after POST or PUT never include secretKey or hmac. They include hasSecretKey and hasHmac as booleans. PUT without secretKey keeps the stored secret. The same rule applies to hmac. Sending an empty string clears nothing; omit the key to keep the old value.

isDefault is false for every manual method.

### 11.4 CRUD

| **Method** | **Path**              | **Behavior**                                       |
|------------|-----------------------|----------------------------------------------------|
| GET        | /payment-methods      | Paginated list. Query: page, limit, type, isActive |
| GET        | /payment-methods/{id} | One method, without secrets                        |
| POST       | /payment-methods      | Create. HTTP 201                                   |
| PUT        | /payment-methods/{id} | Update. Logo follows section 0.6                   |
| DELETE     | /payment-methods/{id} | **409** if a payment in pending still uses it      |

### 11.5 Parent payment and approval

This replaces POST /subscribe in section 9.1.

### GET \`/payment-methods\` on \`/api/parents\`

Active methods only. No pagination.

Manual item: id, name, nameAr, logo, type.

Integration item: those keys plus publicKey, integrationId, environment, and isDefault.

secretKey, hmac, and callbackUrl are never in this response.

### POST \`/subscribe\` on \`/api/parents\`

> {  
> "parentPlanId": "pp1",  
> "paymentMethodId": "pm1",  
> "receipt": null  
> }

| **Rule**                                         | **Result**                                  |
|--------------------------------------------------|---------------------------------------------|
| paymentMethodId is missing, inactive, or unknown | 400                                         |
| Method is manual and receipt is missing          | 400\. receipt is a FileUpload (section 0.6) |
| Method is integration and receipt is sent        | 400                                         |
| Parent already has an active subscription        | 409                                         |
| Plan is missing or inactive                      | 404                                         |

**Manual.** The response payment status is pending. The plan does not start. The receipt is stored as a URL.

**Integration.** The response payment status is processing. The plan does not start yet. The parent app uses publicKey, integrationId, and environment to open the gateway. The gateway then calls callbackUrl.

Callback body is the gateway's own payload. The server checks it with the stored HMAC. A valid success sets the payment to paid and starts the subscription: startDate is that day, endDate is startDate plus durationDays. A valid failure sets the payment to failed and does not start a subscription. An invalid HMAC returns **400** and does not change the payment.

The callback route is public. It does not use the parent token. It is the callbackUrl saved on that integration method.

Subscribe response data:

> {  
> "paymentId": "pay1",  
> "status": "pending",  
> "amount": 100,  
> "paymentMethod": { "id": "pm1", "name": "Bank transfer", "type": "manual" },  
> "receipt": "https://cdn.kidsero.com/storage/receipts/pay1.jpg",  
> "subscription": null  
> }

subscription is null until the plan starts. After an approved manual payment or a successful callback, it is the subscription object from section 9.1, with paymentReference removed. The payment id is the reference.

### GET \`/parent-payments\` on \`/api/superadmin\`

Query: page, limit, status (pending, approved, rejected, processing, paid, failed), type (manual, integration).

> {  
> "id": "pay1",  
> "status": "pending",  
> "amount": 100,  
> "receipt": "https://cdn.kidsero.com/storage/receipts/pay1.jpg",  
> "createdAt": "2026-12-08T14:00:00Z",  
> "decidedAt": null,  
> "rejectReason": null,  
> "parent": { "id": "pr1", "name": "Hassan", "phone": "+201222222222" },  
> "parentPlan": { "id": "pp1", "name": "Pro", "nameAr": "برو", "price": 100 },  
> "paymentMethod": { "id": "pm1", "name": "Bank transfer", "nameAr": "تحويل بنكي", "type": "manual" }  
> }

receipt is null for an integration payment.

### POST \`/parent-payments/{id}/approve\`

No body. Only a manual payment in pending. Status becomes approved. The subscription starts on the approval day for durationDays. **409** otherwise.

If the parent already has an active subscription at approval time, the response is **409** and the payment stays pending.

### POST \`/parent-payments/{id}/reject\`

> { "reason": "Receipt is unreadable" }

reason is required. Only a manual payment in pending. Status becomes rejected. No subscription is created. **409** otherwise.

## Decisions added in v1.4

32. **School plan.** Creating an organization requires planId. An existing organization gets or changes its plan with PUT /organization/{id}. The dropdown calls GET /plan/select and receives only id, name, and nameAr.

33. **Payment methods.** manual stores name, Arabic name, logo, and active flag. The parent uploads a receipt and the super admin approves or rejects it. The plan starts only on approval.

34. **Integration methods.** The gateway record stores environment (test or live), logo, active, default, secret key, public key, integration id, HMAC, and callback URL. Only one integration method is the default. Secret key and HMAC are never returned. The plan starts only after a valid successful gateway callback.
