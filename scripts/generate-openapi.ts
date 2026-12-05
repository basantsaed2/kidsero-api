import fs from "node:fs";
import path from "node:path";
import SwaggerParser from "@apidevtools/swagger-parser";
import app from "../src/app";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type JsonObject = Record<string, unknown>;

function ref(name: string): JsonObject {
  return { $ref: `#/components/schemas/${name}` };
}

function envelope(dataSchema: JsonObject, exampleData: unknown): JsonObject {
  return {
    type: "object",
    required: ["message", "data"],
    properties: {
      message: { type: "string", example: "success" },
      data: dataSchema,
    },
    example: {
      message: "success",
      data: exampleData,
    },
  };
}

function paginated(itemRefName: string, itemExample: unknown): JsonObject {
  return envelope(
    {
      type: "object",
      required: ["items", "pagination"],
      properties: {
        items: { type: "array", items: ref(itemRefName) },
        pagination: ref("Pagination"),
      },
    },
    {
      items: [itemExample],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }
  );
}

function errorResponses(codes: number[]): JsonObject {
  const descriptions: Record<number, string> = {
    400: "Validation failed or bad request",
    401: "Missing, invalid, or revoked token",
    403: "Forbidden (wrong panel or missing permission)",
    404: "Resource not found",
    409: "Conflict (duplicate or resource in use)",
  };
  const out: JsonObject = {};
  for (const code of codes) {
    out[String(code)] = {
      description: descriptions[code] ?? "Error",
      content: {
        "application/json": {
          schema: ref("ErrorResponse"),
        },
      },
    };
  }
  return out;
}

function queryParam(
  name: string,
  schema: JsonObject,
  description: string,
  required = false
): JsonObject {
  return { name, in: "query", required, description, schema };
}

function pathParam(name: string, description = "Resource UUID"): JsonObject {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string", format: "uuid" },
  };
}

const paginationQueryParams: JsonObject[] = [
  queryParam("page", { type: "integer", minimum: 1, default: 1 }, "Page number"),
  queryParam("limit", { type: "integer", minimum: 1, maximum: 100, default: 20 }, "Page size (max 100)"),
  queryParam("search", { type: "string" }, "Search text (matches English and Arabic fields)"),
];

function jsonBody(schema: JsonObject, example?: unknown): JsonObject {
  return {
    required: true,
    content: {
      "application/json": {
        schema,
        ...(example !== undefined ? { example } : {}),
      },
    },
  };
}

function okResponse(schema: JsonObject, description = "Success"): JsonObject {
  return {
    "200": {
      description,
      content: { "application/json": { schema } },
    },
  };
}

function createdResponse(schema: JsonObject, description = "Created"): JsonObject {
  return {
    "201": {
      description,
      content: { "application/json": { schema } },
    },
  };
}

const securedSuperAdmin = [{ superadminAuth: [] }];
const securedOrg = [{ orgAuth: [] }];
const securedDriver = [{ driverAuth: [] }];
const securedParent = [{ parentAuth: [] }];

/** FCM token (extension, not in contract v2). */
const fcmTokenProperty: JsonObject = { type: "string", minLength: 1, maxLength: 512 };

/** Optional device keys on parent login/signup (extension, not in contract v2). */
const parentDeviceAuthProperties: JsonObject = {
  fcmToken: {
    ...fcmTokenProperty,
    "x-extension": true,
    description:
      "Not in contract v2. Optional FCM token; registered after the account is verified (login) or created (signup). Requires platform.",
  },
  platform: {
    type: "string",
    enum: ["android", "ios"],
    "x-extension": true,
    description: "Not in contract v2. Required when fcmToken is sent (400 on field platform otherwise).",
  },
  language: {
    type: "string",
    enum: ["ar", "en"],
    default: "ar",
    "x-extension": true,
    description: "Not in contract v2. Push text language; defaults to ar.",
  },
};

function securityForPath(p: string) {
  if (p.startsWith("/api/superadmin")) return securedSuperAdmin;
  if (p.startsWith("/api/organization")) return securedOrg;
  if (p.startsWith("/api/parents")) return securedParent;
  return securedDriver;
}

// ── Reusable Example Objects ───────────────────────────────────────────────
const examples = {
  fileUpload: (fileName: string, mimeType = "image/png") => ({
    fileName,
    mimeType,
    base64: TINY_PNG_BASE64,
  }),
  country: { id: "ctr-1", name: "Egypt", nameAr: "مصر" },
  city: {
    id: "c-1",
    name: "Cairo",
    nameAr: "القاهرة",
    countryId: "ctr-1",
    countryName: "Egypt",
    countryNameAr: "مصر",
  },
  orgType: { id: "ot-1", name: "School", nameAr: "مدرسة" },
  vehicleType: { id: "vt-1", name: "Mini bus", nameAr: "ميني باص", capacity: 20, status: "active" },
  orgVehicleType: { id: "vt-1", name: "Mini bus", nameAr: "ميني باص" },
  plan: {
    id: "pl-1",
    name: "Basic",
    nameAr: "الأساسية",
    pricePerStudent: 10.5,
    pricePerVehicle: 100,
    features: ["Live tracking", "Parent notifications"],
    featuresAr: ["التتبع المباشر", "إشعارات أولياء الأمور"],
    freeStudentLimit: 20,
    freeVehicleLimit: 1,
  },
  settings: { cuttingDate: "2026-12-25", dueDuration: 10, collectDate: "2026-12-28" },
  zone: {
    id: "z-1",
    name: "Nasr City A",
    nameAr: "مدينة نصر أ",
    cityId: "c-1",
    cityName: "Cairo",
    cityNameAr: "القاهرة",
    zoneType: "circle",
    centerOfCoverageArea: { lat: 30.0561, lng: 31.3301 },
    coverageAreaRadius: 2500,
    points: null,
  },
  organization: {
    id: "o-1",
    name: "Future School",
    nameAr: "مدرسة المستقبل",
    email: "info@future.com",
    phone: "+201000000000",
    address: "12 Street, Nasr City",
    addressAr: "12 شارع، مدينة نصر",
    logo: "http://localhost:3000/uploads/organizations/logo.png",
    cityId: "c-1",
    cityName: "Cairo",
    cityNameAr: "القاهرة",
    countryId: "ctr-1",
    countryName: "Egypt",
    countryNameAr: "مصر",
    orgTypeId: "ot-1",
    orgTypeName: "School",
    orgTypeNameAr: "مدرسة",
    planId: "pl-1",
    planName: "Basic",
    planNameAr: "الأساسية",
    orgCollectCash: true,
    status: "active",
    cuttingDate: "2026-12-25",
    dueDuration: 10,
    collectDate: "2026-12-28",
  },
  role: {
    id: "r-1",
    name: "Support",
    nameAr: "الدعم",
    permissions: [{ name: "vehicles", actions: ["view", "create"] }],
  },
  admin: {
    id: "a-1",
    name: "Ali",
    email: "ali@kidsero.com",
    roleId: "r-1",
    roleName: "Support",
    roleNameAr: "الدعم",
  },
  vehicle: {
    id: "v-1",
    busNum: "12",
    plateNum: "ABC123",
    maxSeats: 30,
    licenseImage: "http://localhost:3000/uploads/vehicles/lic.png",
    licenseExpiryDate: "2027-01-15",
    vehicleTypeId: "vt-1",
    vehicleTypeName: "Mini bus",
    vehicleTypeNameAr: "ميني باص",
    busImage: "http://localhost:3000/uploads/vehicles/bus.png",
  },
  driver: {
    id: "d-1",
    name: "Omar",
    phone: "+201000000001",
    nationalId: "29901011234567",
    licenseExpiryDate: "2027-06-01",
    licenseImage: "http://localhost:3000/uploads/drivers/lic.png",
    driverImage: "http://localhost:3000/uploads/drivers/drv.png",
    nationalIdImage: null,
  },
  coordinator: {
    id: "co-1",
    name: "Sara",
    phone: "+201000000002",
    nationalId: "29901011234568",
    driverImage: null,
    nationalIdImage: null,
  },
  student: {
    id: "s-1",
    name: "Ahmed",
    grade: "3",
    classroom: "A",
    zoneId: "z-1",
    zoneName: "Nasr City A",
    zoneNameAr: "مدينة نصر أ",
    parentNum: "+201200000000",
    studentCode: "STU-0001",
    studentImage: null,
  },
  pickupPoint: {
    id: "p-1",
    pickupPointName: "Gate 3",
    pickupPointNameAr: "البوابة 3",
    address: "12 Street, Nasr City",
    addressAr: "12 شارع، مدينة نصر",
    lat: 30.0561,
    lng: 31.3301,
    zoneId: "z-1",
    zoneName: "Nasr City A",
    zoneNameAr: "مدينة نصر أ",
  },
  route: {
    id: "rt-1",
    routeName: "Route 1",
    routeNameAr: "الخط 1",
    pickupPoints: [
      {
        pickupPointId: "p-1",
        pickupPointName: "Gate 3",
        pickupPointNameAr: "البوابة 3",
        lat: 30.0561,
        lng: 31.3301,
        order: 1,
      },
    ],
  },
  trip: {
    id: "t-1",
    rideName: "Morning Route 1",
    rideNameAr: "رحلة الصباح 1",
    rideType: "morning",
    frequency: "repeat",
    repeatType: "limited",
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    startTime: "07:00",
    status: "notStarted",
    driver: { id: "d-1", name: "Omar" },
    coordinator: { id: "co-1", name: "Sara" },
    vehicle: { id: "v-1", busNum: "12", plateNum: "ABC123" },
    route: { id: "rt-1", routeName: "Route 1", routeNameAr: "الخط 1" },
    students: [{ id: "s-1", name: "Ahmed", studentCode: "STU-0001" }],
  },
  invoice: {
    invoiceNum: "INV-2026-0001",
    orgName: "Future School",
    orgNameAr: "مدرسة المستقبل",
    startDate: "2026-10-01",
    endDate: "2026-10-31",
    paidStatus: "unpaid",
    summary: { totalStudents: 120, totalVehicles: 6 },
    cash: 1550,
    remainingCash: 1550,
  },
  driverProfile: {
    id: "d-1",
    name: "Omar",
    phone: "+201000000001",
    nationalId: "29901011234567",
    image: "http://localhost:3000/uploads/drivers/drv.png",
    role: "driver",
    organizationName: "Future School",
  },
  driverTripItem: {
    id: "run-1",
    rideName: "Morning Route 1",
    rideNameAr: "رحلة الصباح 1",
    rideType: "morning",
    date: "2026-12-01",
    startTime: "07:00",
    status: "notStarted",
    routeName: "Route 1",
    routeNameAr: "الخط 1",
    vehicle: { busNum: "12", plateNum: "ABC123" },
    studentsCount: 25,
  },
  driverTripDetail: {
    id: "run-1",
    rideName: "Morning Route 1",
    rideNameAr: "رحلة الصباح 1",
    rideType: "morning",
    date: "2026-12-01",
    startTime: "07:00",
    status: "notStarted",
    driver: { id: "d-1", name: "Omar", phone: "+201000000001" },
    coordinator: { id: "co-1", name: "Sara", phone: "+201000000002" },
    vehicle: { id: "v-1", busNum: "12", plateNum: "ABC123", maxSeats: 30 },
    route: {
      id: "rt-1",
      routeName: "Route 1",
      routeNameAr: "الخط 1",
      pickupPoints: [
        {
          id: "p-1",
          pickupPointName: "Gate 3",
          pickupPointNameAr: "البوابة 3",
          address: "12 Street",
          addressAr: "12 شارع",
          lat: 30.0561,
          lng: 31.3301,
          order: 1,
          status: "pending",
          arrivedAt: null,
          completedAt: null,
        },
      ],
    },
    students: [
      {
        id: "s-1",
        name: "Ahmed",
        studentCode: "STU-0001",
        grade: "3",
        classroom: "A",
        image: null,
        parentNum: "+201200000000",
        pickupPointId: "p-1",
      },
    ],
  },
  driverTripHistory: {
    id: "run-0",
    rideName: "Morning Route 1",
    rideNameAr: "رحلة الصباح 1",
    rideType: "morning",
    date: "2026-11-25",
    status: "finished",
    startedAt: "2026-11-25T05:01:00Z",
    endedAt: "2026-11-25T06:10:00Z",
    studentsCount: 25,
  },
  tripTrack: {
    tripId: "t-1",
    tripStatus: "inProgress",
    currentPickupPointId: "p-2",
    pickupPoints: [
      {
        pickupPointId: "p-1",
        pickupPointName: "Gate 3",
        pickupPointNameAr: "البوابة 3",
        order: 1,
        status: "completed",
        arrivedAt: "2026-12-01T05:10:00Z",
        completedAt: "2026-12-01T05:14:00Z",
      },
      {
        pickupPointId: "p-2",
        pickupPointName: "Gate 5",
        pickupPointNameAr: "البوابة 5",
        order: 2,
        status: "arrived",
        arrivedAt: "2026-12-01T05:22:00Z",
        completedAt: null,
      },
    ],
  },
  tripAlert: {
    id: "al-2",
    tripId: "t-1",
    alertType: "arrived",
    pickupPointId: "p-2",
    pickupPointName: "Gate 5",
    pickupPointNameAr: "البوابة 5",
    order: 2,
    students: [{ id: "s-2", name: "Mona", parentNum: "+201300000000" }],
    createdAt: "2026-12-01T05:22:00Z",
  },
  arriveResponse: {
    tripId: "run-1",
    pickupPointId: "p-2",
    order: 2,
    status: "arrived",
    arrivedAt: "2026-12-01T05:22:00Z",
    alert: { id: "al-2", alertType: "arrived" },
  },
  completeResponse: {
    tripId: "run-1",
    completedPickupPointId: "p-2",
    nextPickupPoint: { pickupPointId: "p-3", order: 3, status: "approaching" },
    alert: { id: "al-3", alertType: "approaching", pickupPointId: "p-3" },
  },
  existingStudent: {
    id: "s-1",
    studentCode: "STU-0001",
    name: "Ahmed",
    studentImage: "http://localhost:3000/uploads/students/s1.png",
    parentNum: "+201200000000",
    currentOrganization: { id: "o-1", name: "Future School", nameAr: "مدرسة المستقبل" },
  },
  parentUser: { id: "pr-1", name: "Hassan", phone: "+201222222222", image: null },
  parentChild: {
    id: "s-1",
    name: "Ahmed",
    studentCode: "STU-0001",
    image: "http://localhost:3000/uploads/students/s1.png",
    grade: "3",
    classroom: "A",
    organizationName: "Future School",
    organizationNameAr: "مدرسة المستقبل",
    pickupPointId: "p-3",
  },
  parentHome: {
    children: [
      {
        id: "s-1",
        name: "Ahmed",
        studentCode: "STU-0001",
        image: "http://localhost:3000/uploads/students/s1.png",
        trips: [
          {
            id: "run-1",
            rideName: "Morning Route 1",
            rideNameAr: "رحلة الصباح 1",
            rideType: "morning",
            date: "2026-12-01",
            startTime: "07:00",
            status: "inProgress",
            studentPickupPointId: "p-3",
            currentPickupPointId: "p-2",
            pickupPoints: [
              {
                id: "p-1",
                pickupPointName: "Gate 3",
                pickupPointNameAr: "البوابة 3",
                order: 1,
                status: "completed",
                isStudentStop: false,
                arrivedAt: "2026-12-01T05:10:00Z",
                completedAt: "2026-12-01T05:14:00Z",
              },
              {
                id: "p-2",
                pickupPointName: "Gate 5",
                pickupPointNameAr: "البوابة 5",
                order: 2,
                status: "arrived",
                isStudentStop: false,
                arrivedAt: "2026-12-01T05:22:00Z",
                completedAt: null,
              },
              {
                id: "p-3",
                pickupPointName: "Main Street",
                pickupPointNameAr: "الشارع الرئيسي",
                order: 3,
                status: "pending",
                isStudentStop: true,
                arrivedAt: null,
                completedAt: null,
              },
            ],
          },
        ],
      },
    ],
  },
  parentNotification: {
    id: "pn-1",
    alertType: "driverComing",
    studentId: "s-1",
    studentName: "Ahmed",
    tripId: "run-1",
    rideName: "Morning Route 1",
    rideNameAr: "رحلة الصباح 1",
    pickupPointId: "p-2",
    pickupPointName: "Gate 5",
    pickupPointNameAr: "البوابة 5",
    order: 2,
    createdAt: "2026-12-01T05:22:00Z",
  },
};

function buildCrudPaths(opts: {
  basePath: string;
  tag: string;
  resourceName: string;
  schemaRef: string;
  example: unknown;
  createBodySchema: JsonObject;
  createExample: unknown;
  updateBodySchema: JsonObject;
  updateExample: unknown;
  extraListParams?: JsonObject[];
  conflictOnDelete?: boolean;
}): JsonObject {
  const {
    basePath,
    tag,
    resourceName,
    schemaRef,
    example,
    createBodySchema,
    createExample,
    updateBodySchema,
    updateExample,
    extraListParams = [],
    conflictOnDelete = true,
  } = opts;

  const security = securityForPath(basePath);

  return {
    [basePath]: {
      get: {
        tags: [tag],
        summary: `List ${resourceName}s`,
        security,
        parameters: [...paginationQueryParams, ...extraListParams],
        responses: {
          ...okResponse(paginated(schemaRef, example)),
          ...errorResponses([400, 401, 403]),
        },
      },
      post: {
        tags: [tag],
        summary: `Create ${resourceName}`,
        security,
        requestBody: jsonBody(createBodySchema, createExample),
        responses: {
          ...createdResponse(envelope(ref(schemaRef), example)),
          ...errorResponses([400, 401, 403, 409]),
        },
      },
    },
    [`${basePath}/{id}`]: {
      get: {
        tags: [tag],
        summary: `Get ${resourceName} by ID`,
        security,
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope(ref(schemaRef), example)),
          ...errorResponses([401, 403, 404]),
        },
      },
      put: {
        tags: [tag],
        summary: `Update ${resourceName}`,
        security,
        parameters: [pathParam("id")],
        requestBody: jsonBody(updateBodySchema, updateExample),
        responses: {
          ...okResponse(envelope(ref(schemaRef), example)),
          ...errorResponses([400, 401, 403, 404, 409]),
        },
      },
      delete: {
        tags: [tag],
        summary: `Delete ${resourceName}`,
        security,
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope({ type: "object" }, {})),
          ...errorResponses(conflictOnDelete ? [401, 403, 404, 409] : [401, 403, 404]),
        },
      },
    },
  };
}

// ── Components ─────────────────────────────────────────────────────────────
const components: JsonObject = {
  securitySchemes: {
    superadminAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "JWT Bearer token returned from /api/superadmin/login",
    },
    orgAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "JWT Bearer token returned from /api/organization/login",
    },
    driverAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "JWT Bearer token returned from /api/drivers/login",
    },
    parentAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "JWT Bearer token returned from /api/parents/login or /api/parents/signup",
    },
  },
  schemas: {
    Pagination: {
      type: "object",
      required: ["page", "limit", "total", "totalPages"],
      properties: {
        page: { type: "integer", example: 1 },
        limit: { type: "integer", example: 20 },
        total: { type: "integer", example: 134 },
        totalPages: { type: "integer", example: 7 },
      },
    },
    ErrorItem: {
      type: "object",
      required: ["field", "message"],
      properties: {
        field: { type: "string", example: "email" },
        message: { type: "string", example: "Email is invalid" },
      },
    },
    ErrorResponse: {
      type: "object",
      required: ["message", "errors"],
      properties: {
        message: { type: "string", example: "Validation failed" },
        errors: { type: "array", items: ref("ErrorItem") },
      },
    },
    FileUpload: {
      type: "object",
      required: ["fileName", "mimeType", "base64"],
      properties: {
        fileName: { type: "string", example: "image.png" },
        mimeType: { type: "string", enum: ["image/jpeg", "image/jpg", "image/png"], example: "image/png" },
        base64: { type: "string", description: "Raw Base64 without data URI prefix", example: TINY_PNG_BASE64 },
      },
    },
    LatLngPoint: {
      type: "object",
      required: ["lat", "lng"],
      properties: {
        lat: { type: "number", minimum: -90, maximum: 90, example: 30.0561 },
        lng: { type: "number", minimum: -180, maximum: 180, example: 31.3301 },
      },
    },
    PermissionItem: {
      type: "object",
      required: ["name", "actions"],
      properties: {
        name: { type: "string", example: "vehicles" },
        actions: {
          type: "array",
          items: { type: "string", enum: ["view", "create", "update", "delete"] },
        },
      },
    },
    AssignablePermission: {
      type: "object",
      required: ["name", "nameAr", "actions"],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        actions: {
          type: "array",
          items: { type: "string", enum: ["view", "create", "update", "delete"] },
        },
      },
    },
    AdminLoginResponse: {
      type: "object",
      required: ["user", "token"],
      properties: {
        user: {
          type: "object",
          required: ["email", "username", "permissions", "rolename", "rolenameAr"],
          properties: {
            email: { type: "string", format: "email" },
            username: { type: "string" },
            permissions: { type: "array", items: ref("PermissionItem") },
            rolename: { type: "string" },
            rolenameAr: { type: "string", nullable: true },
          },
        },
        token: { type: "string" },
      },
    },
    DriverLoginResponse: {
      type: "object",
      required: ["user", "token"],
      properties: {
        user: {
          type: "object",
          required: ["id", "name", "phone", "image", "role"],
          properties: {
            id: { type: "string", readOnly: true },
            name: { type: "string" },
            phone: { type: "string" },
            image: { type: "string", format: "uri", nullable: true, readOnly: true },
            role: { type: "string", enum: ["driver", "coordinator"] },
          },
        },
        token: { type: "string" },
      },
    },
    Country: {
      type: "object",
      required: ["id", "name", "nameAr"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
      },
    },
    City: {
      type: "object",
      required: ["id", "name", "nameAr", "countryId", "countryName", "countryNameAr"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
        countryId: { type: "string" },
        countryName: { type: "string", readOnly: true },
        countryNameAr: { type: "string", readOnly: true },
      },
    },
    OrganizationType: {
      type: "object",
      required: ["id", "name", "nameAr"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
      },
    },
    VehicleType: {
      type: "object",
      required: ["id", "name", "nameAr", "capacity", "status"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
        capacity: { type: "integer" },
        status: { type: "string", enum: ["active", "inActive"] },
      },
    },
    OrgVehicleType: {
      type: "object",
      required: ["id", "name", "nameAr"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
      },
    },
    Plan: {
      type: "object",
      required: [
        "id",
        "name",
        "nameAr",
        "pricePerStudent",
        "pricePerVehicle",
        "features",
        "featuresAr",
        "freeStudentLimit",
        "freeVehicleLimit",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
        pricePerStudent: { type: "number" },
        pricePerVehicle: { type: "number" },
        features: { type: "array", items: { type: "string" } },
        featuresAr: { type: "array", items: { type: "string" } },
        freeStudentLimit: { type: "integer" },
        freeVehicleLimit: { type: "integer" },
      },
    },
    Settings: {
      type: "object",
      required: ["cuttingDate", "dueDuration", "collectDate"],
      properties: {
        cuttingDate: { type: "string", format: "date", example: "2026-12-25" },
        dueDuration: { type: "integer", minimum: 0, example: 10 },
        collectDate: { type: "string", format: "date", example: "2026-12-28" },
      },
    },
    Zone: {
      type: "object",
      required: [
        "id",
        "name",
        "nameAr",
        "cityId",
        "cityName",
        "cityNameAr",
        "zoneType",
        "centerOfCoverageArea",
        "coverageAreaRadius",
        "points",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
        cityId: { type: "string" },
        cityName: { type: "string", readOnly: true },
        cityNameAr: { type: "string", readOnly: true },
        zoneType: { type: "string", enum: ["circle", "polygon"] },
        centerOfCoverageArea: { allOf: [ref("LatLngPoint")], nullable: true },
        coverageAreaRadius: { type: "integer", nullable: true },
        points: { type: "array", items: ref("LatLngPoint"), nullable: true },
      },
    },
    Organization: {
      type: "object",
      required: [
        "id",
        "name",
        "nameAr",
        "email",
        "phone",
        "address",
        "addressAr",
        "logo",
        "cityId",
        "cityName",
        "cityNameAr",
        "countryId",
        "countryName",
        "countryNameAr",
        "orgTypeId",
        "orgTypeName",
        "orgTypeNameAr",
        "planId",
        "planName",
        "planNameAr",
        "orgCollectCash",
        "status",
        "cuttingDate",
        "dueDuration",
        "collectDate",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string" },
        email: { type: "string", format: "email" },
        phone: { type: "string" },
        address: { type: "string" },
        addressAr: { type: "string" },
        logo: { type: "string", format: "uri", nullable: true, readOnly: true },
        cityId: { type: "string" },
        cityName: { type: "string", readOnly: true },
        cityNameAr: { type: "string", readOnly: true },
        countryId: { type: "string" },
        countryName: { type: "string", readOnly: true },
        countryNameAr: { type: "string", readOnly: true },
        orgTypeId: { type: "string" },
        orgTypeName: { type: "string", readOnly: true },
        orgTypeNameAr: { type: "string", readOnly: true },
        planId: { type: "string", nullable: true },
        planName: { type: "string", nullable: true, readOnly: true },
        planNameAr: { type: "string", nullable: true, readOnly: true },
        orgCollectCash: { type: "boolean" },
        status: { type: "string", enum: ["active", "inActive"] },
        cuttingDate: { type: "string", format: "date", nullable: true },
        dueDuration: { type: "integer", nullable: true },
        collectDate: { type: "string", format: "date", nullable: true },
      },
    },
    Role: {
      type: "object",
      required: ["id", "name", "nameAr", "permissions"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        nameAr: { type: "string", nullable: true },
        permissions: { type: "array", items: ref("PermissionItem") },
      },
    },
    Admin: {
      type: "object",
      required: ["id", "name", "email", "roleId", "roleName", "roleNameAr"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        email: { type: "string", format: "email" },
        roleId: { type: "string" },
        roleName: { type: "string", readOnly: true },
        roleNameAr: { type: "string", nullable: true, readOnly: true },
      },
    },
    Vehicle: {
      type: "object",
      required: [
        "id",
        "busNum",
        "plateNum",
        "maxSeats",
        "licenseImage",
        "licenseExpiryDate",
        "vehicleTypeId",
        "vehicleTypeName",
        "vehicleTypeNameAr",
        "busImage",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        busNum: { type: "string" },
        plateNum: { type: "string" },
        maxSeats: { type: "integer" },
        licenseImage: { type: "string", format: "uri", nullable: true, readOnly: true },
        licenseExpiryDate: { type: "string", format: "date" },
        vehicleTypeId: { type: "string" },
        vehicleTypeName: { type: "string", readOnly: true },
        vehicleTypeNameAr: { type: "string", readOnly: true },
        busImage: { type: "string", format: "uri", nullable: true, readOnly: true },
      },
    },
    Driver: {
      type: "object",
      required: [
        "id",
        "name",
        "phone",
        "nationalId",
        "licenseExpiryDate",
        "licenseImage",
        "driverImage",
        "nationalIdImage",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        phone: { type: "string" },
        nationalId: { type: "string" },
        licenseExpiryDate: { type: "string", format: "date", nullable: true },
        licenseImage: { type: "string", format: "uri", nullable: true, readOnly: true },
        driverImage: { type: "string", format: "uri", nullable: true, readOnly: true },
        nationalIdImage: { type: "string", format: "uri", nullable: true, readOnly: true },
      },
    },
    Coordinator: {
      type: "object",
      required: ["id", "name", "phone", "nationalId", "driverImage", "nationalIdImage"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        phone: { type: "string" },
        nationalId: { type: "string" },
        driverImage: { type: "string", format: "uri", nullable: true, readOnly: true },
        nationalIdImage: { type: "string", format: "uri", nullable: true, readOnly: true },
      },
    },
    Student: {
      type: "object",
      required: [
        "id",
        "name",
        "grade",
        "classroom",
        "zoneId",
        "zoneName",
        "zoneNameAr",
        "parentNum",
        "studentCode",
        "studentImage",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        grade: { type: "string" },
        classroom: { type: "string" },
        zoneId: { type: "string" },
        zoneName: { type: "string", readOnly: true },
        zoneNameAr: { type: "string", readOnly: true },
        parentNum: { type: "string" },
        studentCode: { type: "string", readOnly: true, example: "STU-0001" },
        studentImage: { type: "string", format: "uri", nullable: true, readOnly: true },
      },
    },
    PickupPoint: {
      type: "object",
      required: [
        "id",
        "pickupPointName",
        "pickupPointNameAr",
        "address",
        "addressAr",
        "lat",
        "lng",
        "zoneId",
        "zoneName",
        "zoneNameAr",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        pickupPointName: { type: "string" },
        pickupPointNameAr: { type: "string", nullable: true },
        address: { type: "string" },
        addressAr: { type: "string", nullable: true },
        lat: { type: "number" },
        lng: { type: "number" },
        zoneId: { type: "string" },
        zoneName: { type: "string", readOnly: true },
        zoneNameAr: { type: "string", readOnly: true },
      },
    },
    Route: {
      type: "object",
      required: ["id", "routeName", "routeNameAr", "pickupPoints"],
      properties: {
        id: { type: "string", readOnly: true },
        routeName: { type: "string" },
        routeNameAr: { type: "string", nullable: true },
        pickupPoints: {
          type: "array",
          items: {
            type: "object",
            required: ["pickupPointId", "pickupPointName", "pickupPointNameAr", "lat", "lng", "order"],
            properties: {
              pickupPointId: { type: "string" },
              pickupPointName: { type: "string", readOnly: true },
              pickupPointNameAr: { type: "string", nullable: true, readOnly: true },
              lat: { type: "number", readOnly: true },
              lng: { type: "number", readOnly: true },
              order: { type: "integer", minimum: 1 },
            },
          },
        },
      },
    },
    Trip: {
      type: "object",
      required: [
        "id",
        "rideName",
        "rideNameAr",
        "rideType",
        "frequency",
        "repeatType",
        "startDate",
        "endDate",
        "startTime",
        "status",
        "driver",
        "coordinator",
        "vehicle",
        "route",
        "students",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        frequency: { type: "string", enum: ["once", "repeat"] },
        repeatType: { type: "string", enum: ["limited", "unlimited"], nullable: true },
        startDate: { type: "string", format: "date" },
        endDate: { type: "string", format: "date", nullable: true },
        startTime: { type: "string", example: "07:00" },
        status: {
          type: "string",
          readOnly: true,
          enum: ["notStarted", "inProgress", "finished", "canceled"],
        },
        driver: {
          type: "object",
          readOnly: true,
          properties: { id: { type: "string" }, name: { type: "string" } },
        },
        coordinator: {
          type: "object",
          nullable: true,
          readOnly: true,
          properties: { id: { type: "string" }, name: { type: "string" } },
        },
        vehicle: {
          type: "object",
          readOnly: true,
          properties: {
            id: { type: "string" },
            busNum: { type: "string" },
            plateNum: { type: "string" },
          },
        },
        route: {
          type: "object",
          readOnly: true,
          properties: {
            id: { type: "string" },
            routeName: { type: "string" },
            routeNameAr: { type: "string", nullable: true },
          },
        },
        students: {
          type: "array",
          readOnly: true,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              studentCode: { type: "string" },
            },
          },
        },
      },
    },
    TripRun: {
      type: "object",
      required: ["id", "status"],
      properties: {
        id: { type: "string", readOnly: true },
        status: { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
        startedAt: { type: "string", format: "date-time", nullable: true, readOnly: true },
        endedAt: { type: "string", format: "date-time", nullable: true, readOnly: true },
        currentPickupPointId: { type: "string", nullable: true, readOnly: true },
      },
    },
    TripTrackResponse: {
      type: "object",
      required: ["tripId", "tripStatus", "currentPickupPointId", "pickupPoints"],
      properties: {
        tripId: { type: "string", readOnly: true },
        tripStatus: { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
        currentPickupPointId: { type: "string", nullable: true, readOnly: true },
        pickupPoints: {
          type: "array",
          items: {
            type: "object",
            required: ["pickupPointId", "pickupPointName", "pickupPointNameAr", "order", "status", "arrivedAt", "completedAt"],
            properties: {
              pickupPointId: { type: "string" },
              pickupPointName: { type: "string" },
              pickupPointNameAr: { type: "string", nullable: true },
              order: { type: "integer" },
              status: { type: "string", enum: ["pending", "approaching", "arrived", "completed"] },
              arrivedAt: { type: "string", format: "date-time", nullable: true },
              completedAt: { type: "string", format: "date-time", nullable: true },
            },
          },
        },
      },
    },
    ExistingStudent: {
      type: "object",
      required: ["id", "studentCode", "name", "studentImage", "parentNum", "currentOrganization"],
      properties: {
        id: { type: "string" },
        studentCode: { type: "string" },
        name: { type: "string" },
        studentImage: { type: "string", format: "uri", nullable: true },
        parentNum: { type: "string" },
        currentOrganization: {
          type: "object",
          nullable: true,
          required: ["id", "name", "nameAr"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            nameAr: { type: "string" },
          },
        },
      },
    },
    ParentUser: {
      type: "object",
      required: ["id", "name", "phone", "image"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        phone: { type: "string" },
        image: { type: "string", format: "uri", nullable: true },
      },
    },
    ParentLoginResponse: {
      type: "object",
      required: ["user", "token"],
      properties: {
        user: ref("ParentUser"),
        token: { type: "string" },
      },
    },
    ParentChild: {
      type: "object",
      required: [
        "id",
        "name",
        "studentCode",
        "image",
        "grade",
        "classroom",
        "organizationName",
        "organizationNameAr",
        "pickupPointId",
      ],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        studentCode: { type: "string" },
        image: { type: "string", format: "uri", nullable: true },
        grade: { type: "string", nullable: true },
        classroom: { type: "string", nullable: true },
        organizationName: { type: "string", nullable: true },
        organizationNameAr: { type: "string", nullable: true },
        pickupPointId: { type: "string", nullable: true },
      },
    },
    ParentHomeTrip: {
      type: "object",
      required: [
        "id",
        "rideName",
        "rideNameAr",
        "rideType",
        "date",
        "startTime",
        "status",
        "studentPickupPointId",
        "currentPickupPointId",
        "pickupPoints",
      ],
      properties: {
        id: { type: "string", description: "trip_run id (same as the driver app)" },
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        date: { type: "string", format: "date" },
        startTime: { type: "string", example: "07:00" },
        status: { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
        studentPickupPointId: { type: "string", nullable: true },
        currentPickupPointId: { type: "string", nullable: true },
        pickupPoints: {
          type: "array",
          items: {
            type: "object",
            required: [
              "id",
              "pickupPointName",
              "pickupPointNameAr",
              "order",
              "status",
              "isStudentStop",
              "arrivedAt",
              "completedAt",
            ],
            properties: {
              id: { type: "string" },
              pickupPointName: { type: "string" },
              pickupPointNameAr: { type: "string", nullable: true },
              order: { type: "integer" },
              status: { type: "string", enum: ["pending", "approaching", "arrived", "completed"] },
              isStudentStop: { type: "boolean" },
              arrivedAt: { type: "string", format: "date-time", nullable: true },
              completedAt: { type: "string", format: "date-time", nullable: true },
            },
          },
        },
      },
    },
    ParentHome: {
      type: "object",
      required: ["children"],
      properties: {
        children: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "name", "studentCode", "image", "trips"],
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              studentCode: { type: "string" },
              image: { type: "string", format: "uri", nullable: true },
              trips: { type: "array", items: ref("ParentHomeTrip") },
            },
          },
        },
      },
    },
    ParentNotification: {
      type: "object",
      required: [
        "id",
        "alertType",
        "studentId",
        "studentName",
        "tripId",
        "rideName",
        "rideNameAr",
        "pickupPointId",
        "pickupPointName",
        "pickupPointNameAr",
        "order",
        "createdAt",
      ],
      properties: {
        id: { type: "string" },
        alertType: { type: "string", enum: ["driverComing", "arrived", "stopUpdated"] },
        studentId: { type: "string" },
        studentName: { type: "string" },
        tripId: { type: "string", description: "trip_run id (same as GET /home)" },
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        pickupPointId: { type: "string" },
        pickupPointName: { type: "string" },
        pickupPointNameAr: { type: "string", nullable: true },
        order: { type: "integer" },
        createdAt: { type: "string", format: "date-time" },
      },
    },
    TripAlertItem: {
      type: "object",
      required: ["id", "tripId", "alertType", "pickupPointId", "pickupPointName", "pickupPointNameAr", "order", "students", "createdAt"],
      properties: {
        id: { type: "string", readOnly: true },
        tripId: { type: "string", readOnly: true },
        alertType: { type: "string", enum: ["approaching", "arrived"] },
        pickupPointId: { type: "string" },
        pickupPointName: { type: "string" },
        pickupPointNameAr: { type: "string", nullable: true },
        order: { type: "integer" },
        students: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "name", "parentNum"],
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              parentNum: { type: "string" },
            },
          },
        },
        createdAt: { type: "string", format: "date-time", readOnly: true },
      },
    },
    PickupPointArriveResponse: {
      type: "object",
      required: ["tripId", "pickupPointId", "order", "status", "arrivedAt", "alert"],
      properties: {
        tripId: { type: "string" },
        pickupPointId: { type: "string" },
        order: { type: "integer" },
        status: { type: "string", enum: ["arrived"] },
        arrivedAt: { type: "string", format: "date-time" },
        alert: {
          type: "object",
          required: ["id", "alertType"],
          properties: {
            id: { type: "string" },
            alertType: { type: "string", enum: ["arrived"] },
          },
        },
      },
    },
    PickupPointCompleteResponse: {
      type: "object",
      required: ["tripId", "completedPickupPointId", "nextPickupPoint", "alert"],
      properties: {
        tripId: { type: "string" },
        completedPickupPointId: { type: "string" },
        nextPickupPoint: {
          type: "object",
          nullable: true,
          properties: {
            pickupPointId: { type: "string" },
            order: { type: "integer" },
            status: { type: "string", enum: ["approaching"] },
          },
        },
        alert: {
          type: "object",
          nullable: true,
          properties: {
            id: { type: "string" },
            alertType: { type: "string", enum: ["approaching"] },
            pickupPointId: { type: "string" },
          },
        },
      },
    },
    DriverProfile: {
      type: "object",
      required: ["id", "name", "phone", "nationalId", "image", "role", "organizationName"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        phone: { type: "string" },
        nationalId: { type: "string", readOnly: true },
        image: { type: "string", format: "uri", nullable: true, readOnly: true },
        role: { type: "string", enum: ["driver", "coordinator"], readOnly: true },
        organizationName: { type: "string", readOnly: true },
      },
    },
    DriverTripListItem: {
      type: "object",
      required: [
        "id",
        "rideName",
        "rideNameAr",
        "rideType",
        "date",
        "startTime",
        "status",
        "routeName",
        "routeNameAr",
        "vehicle",
        "studentsCount",
      ],
      properties: {
        id: { type: "string", readOnly: true, description: "trip_run.id" },
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        date: { type: "string", format: "date" },
        startTime: { type: "string" },
        status: { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
        routeName: { type: "string", readOnly: true },
        routeNameAr: { type: "string", nullable: true, readOnly: true },
        vehicle: {
          type: "object",
          readOnly: true,
          properties: { busNum: { type: "string" }, plateNum: { type: "string" } },
        },
        studentsCount: { type: "integer", readOnly: true },
      },
    },
    DriverTripDetail: {
      type: "object",
      required: [
        "id",
        "rideName",
        "rideNameAr",
        "rideType",
        "date",
        "startTime",
        "status",
        "driver",
        "coordinator",
        "vehicle",
        "route",
        "students",
      ],
      properties: {
        id: { type: "string", readOnly: true },
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        date: { type: "string", format: "date" },
        startTime: { type: "string" },
        status: { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
        driver: {
          type: "object",
          properties: { id: { type: "string" }, name: { type: "string" }, phone: { type: "string" } },
        },
        coordinator: {
          type: "object",
          nullable: true,
          properties: { id: { type: "string" }, name: { type: "string" }, phone: { type: "string" } },
        },
        vehicle: {
          type: "object",
          properties: {
            id: { type: "string" },
            busNum: { type: "string" },
            plateNum: { type: "string" },
            maxSeats: { type: "integer" },
          },
        },
        route: {
          type: "object",
          properties: {
            id: { type: "string" },
            routeName: { type: "string" },
            routeNameAr: { type: "string", nullable: true },
            pickupPoints: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  pickupPointName: { type: "string" },
                  pickupPointNameAr: { type: "string", nullable: true },
                  address: { type: "string" },
                  addressAr: { type: "string", nullable: true },
                  lat: { type: "number" },
                  lng: { type: "number" },
                  order: { type: "integer" },
                  status: { type: "string", enum: ["pending", "approaching", "arrived", "completed"] },
                  arrivedAt: { type: "string", format: "date-time", nullable: true },
                  completedAt: { type: "string", format: "date-time", nullable: true },
                },
              },
            },
          },
        },
        students: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              studentCode: { type: "string", readOnly: true },
              grade: { type: "string" },
              classroom: { type: "string" },
              image: { type: "string", format: "uri", nullable: true, readOnly: true },
              parentNum: { type: "string" },
              pickupPointId: { type: "string", nullable: true },
            },
          },
        },
      },
    },
    DriverTripHistoryItem: {
      type: "object",
      required: ["id", "rideName", "rideNameAr", "rideType", "date", "status", "startedAt", "endedAt", "studentsCount"],
      properties: {
        id: { type: "string", readOnly: true },
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        date: { type: "string", format: "date" },
        status: { type: "string", enum: ["finished", "canceled"] },
        startedAt: { type: "string", format: "date-time", nullable: true },
        endedAt: { type: "string", format: "date-time", nullable: true },
        studentsCount: { type: "integer" },
      },
    },
    Invoice: {
      type: "object",
      required: [
        "invoiceNum",
        "orgName",
        "orgNameAr",
        "startDate",
        "endDate",
        "paidStatus",
        "summary",
        "cash",
        "remainingCash",
      ],
      properties: {
        invoiceNum: { type: "string", readOnly: true, example: "INV-2026-0001" },
        orgName: { type: "string", readOnly: true },
        orgNameAr: { type: "string", readOnly: true },
        startDate: { type: "string", format: "date" },
        endDate: { type: "string", format: "date" },
        paidStatus: { type: "string", enum: ["paid", "unpaid"], readOnly: true },
        summary: {
          type: "object",
          readOnly: true,
          properties: {
            totalStudents: { type: "integer" },
            totalVehicles: { type: "integer" },
          },
        },
        cash: { type: "number", readOnly: true },
        remainingCash: { type: "number", readOnly: true },
      },
    },
    SuperAdminDashboard: {
      type: "object",
      required: ["summary"],
      properties: {
        summary: {
          type: "object",
          properties: {
            organizationNum: { type: "integer" },
            vehicleNum: { type: "integer" },
            driverNum: { type: "integer" },
            userNum: { type: "integer" },
            cities: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  cityId: { type: "string" },
                  cityName: { type: "string" },
                  cityNameAr: { type: "string" },
                  organizationNum: { type: "integer" },
                },
              },
            },
          },
        },
      },
    },
    OrganizationDashboard: {
      type: "object",
      required: [
        "vehiclesNum",
        "driversNum",
        "coordinatorsNum",
        "studentsNum",
        "activeRides",
        "completedRides",
        "routes",
        "canceledRides",
        "morningRides",
        "afternoonRides",
        "tripsByStatus",
      ],
      properties: {
        vehiclesNum: { type: "integer" },
        driversNum: { type: "integer" },
        coordinatorsNum: { type: "integer" },
        studentsNum: { type: "integer" },
        activeRides: { type: "integer" },
        completedRides: { type: "integer" },
        routes: { type: "integer" },
        canceledRides: { type: "integer" },
        morningRides: { type: "integer" },
        afternoonRides: { type: "integer" },
        tripsByStatus: {
          type: "object",
          properties: {
            notStarted: { type: "integer" },
            inProgress: { type: "integer" },
            finished: { type: "integer" },
            canceled: { type: "integer" },
          },
        },
      },
    },
  },
};

// ── Paths ──────────────────────────────────────────────────────────────────
const paths: JsonObject = {
  // Super Admin Auth & Dashboard
  "/api/superadmin/login": {
    post: {
      tags: ["Super Admin / Auth"],
      summary: "Super Admin login",
      security: [],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", format: "email" },
            password: { type: "string", minLength: 1 },
          },
        },
        { email: "admin@kidsero.com", password: "ChangeMe123!" }
      ),
      responses: {
        ...okResponse(
          envelope(ref("AdminLoginResponse"), {
            user: {
              email: "admin@kidsero.com",
              username: "Super Admin",
              permissions: [],
              rolename: "Super Admin",
              rolenameAr: "مدير النظام",
            },
            token: "eyJhbGciOiJIUzI1NiIs...",
          })
        ),
        ...errorResponses([400, 401]),
      },
    },
  },
  "/api/superadmin/dashboard": {
    get: {
      tags: ["Super Admin / Dashboard"],
      summary: "Get Super Admin dashboard summary",
      
      parameters: [
        queryParam("startDate", { type: "string", format: "date" }, "Filter start date (YYYY-MM-DD)"),
        queryParam("endDate", { type: "string", format: "date" }, "Filter end date (YYYY-MM-DD)"),
      ],
      responses: {
        ...okResponse(
          envelope(ref("SuperAdminDashboard"), {
            summary: {
              organizationNum: 5,
              vehicleNum: 10,
              driverNum: 25,
              userNum: 300,
              cities: [{ cityId: "c-1", cityName: "Cairo", cityNameAr: "القاهرة", organizationNum: 5 }],
            },
          })
        ),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/superadmin/role/permissions": {
    get: {
      tags: ["Super Admin / Roles"],
      summary: "Get assignable Super Admin permissions",
      
      responses: {
        ...okResponse(
          envelope(
            { type: "array", items: ref("AssignablePermission") },
            [{ name: "organizations", nameAr: "المؤسسات", actions: ["view", "create", "update", "delete"] }]
          )
        ),
        ...errorResponses([401, 403]),
      },
    },
  },
  ...buildCrudPaths({
    basePath: "/api/superadmin/role",
    tag: "Super Admin / Roles",
    resourceName: "Super Admin role",
    schemaRef: "Role",
    example: examples.role,
    createBodySchema: {
      type: "object",
      required: ["name", "nameAr"],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        permissions: { type: "array", items: ref("PermissionItem") },
      },
    },
    createExample: {
      name: "Support",
      nameAr: "الدعم",
      permissions: [{ name: "organizations", actions: ["view"] }],
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string", nullable: true },
        permissions: { type: "array", items: ref("PermissionItem") },
      },
    },
    updateExample: { name: "Senior Support" },
  }),
  ...buildCrudPaths({
    basePath: "/api/superadmin/admin",
    tag: "Super Admin / Admins",
    resourceName: "Super Admin user",
    schemaRef: "Admin",
    example: examples.admin,
    createBodySchema: {
      type: "object",
      required: ["name", "email", "password", "roleId"],
      properties: {
        name: { type: "string" },
        email: { type: "string", format: "email" },
        password: { type: "string", minLength: 6 },
        roleId: { type: "string" },
      },
    },
    createExample: {
      name: "Ali",
      email: "ali@kidsero.com",
      password: "password123",
      roleId: "r-1",
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        email: { type: "string", format: "email" },
        password: { type: "string", minLength: 6 },
        roleId: { type: "string" },
      },
    },
    updateExample: { name: "Ali Hassan" },
  }),
  ...buildCrudPaths({
    basePath: "/api/superadmin/country",
    tag: "Super Admin / Countries",
    resourceName: "country",
    schemaRef: "Country",
    example: examples.country,
    createBodySchema: {
      type: "object",
      required: ["name", "nameAr"],
      properties: { name: { type: "string" }, nameAr: { type: "string" } },
    },
    createExample: { name: "Egypt", nameAr: "مصر" },
    updateBodySchema: {
      type: "object",
      properties: { name: { type: "string" }, nameAr: { type: "string" } },
    },
    updateExample: { name: "Arab Republic of Egypt" },
  }),
  ...buildCrudPaths({
    basePath: "/api/superadmin/city",
    tag: "Super Admin / Cities",
    resourceName: "city",
    schemaRef: "City",
    example: examples.city,
    extraListParams: [queryParam("countryId", { type: "string" }, "Filter by countryId")],
    createBodySchema: {
      type: "object",
      required: ["name", "nameAr", "countryId"],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        countryId: { type: "string" },
      },
    },
    createExample: { name: "Cairo", nameAr: "القاهرة", countryId: "ctr-1" },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        countryId: { type: "string" },
      },
    },
    updateExample: { name: "New Cairo" },
  }),
  ...buildCrudPaths({
    basePath: "/api/superadmin/organization/type",
    tag: "Super Admin / Organization Types",
    resourceName: "organization type",
    schemaRef: "OrganizationType",
    example: examples.orgType,
    createBodySchema: {
      type: "object",
      required: ["name", "nameAr"],
      properties: { name: { type: "string" }, nameAr: { type: "string" } },
    },
    createExample: { name: "School", nameAr: "مدرسة" },
    updateBodySchema: {
      type: "object",
      properties: { name: { type: "string" }, nameAr: { type: "string" } },
    },
    updateExample: { name: "International School" },
  }),
  "/api/superadmin/organization/invoice/{orgId}": {
    get: {
      tags: ["Super Admin / Invoices"],
      summary: "Get invoices for an organization",
      
      parameters: [
        pathParam("orgId", "Organization UUID"),
        queryParam("startDate", { type: "string", format: "date" }, "Start date (YYYY-MM-DD)"),
        queryParam("endDate", { type: "string", format: "date" }, "End date (YYYY-MM-DD)"),
      ],
      responses: {
        ...okResponse(envelope({ type: "array", items: ref("Invoice") }, [examples.invoice])),
        ...errorResponses([400, 401, 403, 404]),
      },
    },
  },
  "/api/superadmin/organization/generate-invoice/{orgId}": {
    post: {
      tags: ["Super Admin / Invoices"],
      summary: "Generate invoice for an organization",
      
      parameters: [
        pathParam("orgId", "Organization UUID"),
        queryParam("startDate", { type: "string", format: "date" }, "Billing start date (YYYY-MM-DD)", true),
        queryParam("endDate", { type: "string", format: "date" }, "Billing end date (YYYY-MM-DD)", true),
      ],
      responses: {
        ...createdResponse(envelope(ref("Invoice"), examples.invoice)),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  ...buildCrudPaths({
    basePath: "/api/superadmin/organization",
    tag: "Super Admin / Organizations",
    resourceName: "organization",
    schemaRef: "Organization",
    example: examples.organization,
    extraListParams: [
      queryParam("status", { type: "string", enum: ["active", "inActive"] }, "Filter by status"),
      queryParam("cityId", { type: "string" }, "Filter by cityId"),
      queryParam("orgTypeId", { type: "string" }, "Filter by orgTypeId"),
    ],
    createBodySchema: {
      type: "object",
      required: [
        "name",
        "nameAr",
        "email",
        "phone",
        "address",
        "addressAr",
        "password",
        "cityId",
        "countryId",
        "orgTypeId",
        "orgCollectCash",
        "status",
      ],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        email: { type: "string", format: "email" },
        phone: { type: "string" },
        address: { type: "string" },
        addressAr: { type: "string" },
        password: { type: "string", minLength: 6 },
        logo: { allOf: [ref("FileUpload")], nullable: true },
        cityId: { type: "string" },
        countryId: { type: "string" },
        orgTypeId: { type: "string" },
        planId: { type: "string", nullable: true },
        orgCollectCash: { type: "boolean" },
        status: { type: "string", enum: ["active", "inActive"] },
        cuttingDate: { type: "string", format: "date", nullable: true },
        dueDuration: { type: "integer", minimum: 0, nullable: true },
        collectDate: { type: "string", format: "date", nullable: true },
      },
    },
    createExample: {
      name: "Future School",
      nameAr: "مدرسة المستقبل",
      email: "info@future.com",
      phone: "+201000000000",
      address: "12 Street, Nasr City",
      addressAr: "12 شارع، مدينة نصر",
      password: "password123",
      logo: examples.fileUpload("logo.png"),
      cityId: "c-1",
      countryId: "ctr-1",
      orgTypeId: "ot-1",
      planId: "pl-1",
      orgCollectCash: true,
      status: "active",
      cuttingDate: null,
      dueDuration: null,
      collectDate: null,
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        email: { type: "string", format: "email" },
        phone: { type: "string" },
        address: { type: "string" },
        addressAr: { type: "string" },
        password: { type: "string", minLength: 6 },
        logo: { allOf: [ref("FileUpload")], nullable: true },
        cityId: { type: "string" },
        countryId: { type: "string" },
        orgTypeId: { type: "string" },
        planId: { type: "string", nullable: true },
        orgCollectCash: { type: "boolean" },
        status: { type: "string", enum: ["active", "inActive"] },
        cuttingDate: { type: "string", format: "date", nullable: true },
        dueDuration: { type: "integer", minimum: 0, nullable: true },
        collectDate: { type: "string", format: "date", nullable: true },
      },
    },
    updateExample: { name: "Future International School", status: "active" },
  }),
  ...buildCrudPaths({
    basePath: "/api/superadmin/vehicle/type",
    tag: "Super Admin / Vehicle Types",
    resourceName: "vehicle type",
    schemaRef: "VehicleType",
    example: examples.vehicleType,
    extraListParams: [
      queryParam("status", { type: "string", enum: ["active", "inActive"] }, "Filter by status"),
    ],
    createBodySchema: {
      type: "object",
      required: ["name", "nameAr", "capacity", "status"],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        capacity: { type: "integer", minimum: 1 },
        status: { type: "string", enum: ["active", "inActive"] },
      },
    },
    createExample: { name: "Mini bus", nameAr: "ميني باص", capacity: 20, status: "active" },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        capacity: { type: "integer", minimum: 1 },
        status: { type: "string", enum: ["active", "inActive"] },
      },
    },
    updateExample: { capacity: 24 },
  }),
  ...buildCrudPaths({
    basePath: "/api/superadmin/plan",
    tag: "Super Admin / Plans",
    resourceName: "plan",
    schemaRef: "Plan",
    example: examples.plan,
    createBodySchema: {
      type: "object",
      required: [
        "name",
        "nameAr",
        "pricePerStudent",
        "pricePerVehicle",
        "features",
        "featuresAr",
        "freeStudentLimit",
        "freeVehicleLimit",
      ],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        pricePerStudent: { type: "number", minimum: 0 },
        pricePerVehicle: { type: "number", minimum: 0 },
        features: { type: "array", items: { type: "string" } },
        featuresAr: { type: "array", items: { type: "string" } },
        freeStudentLimit: { type: "integer", minimum: 0 },
        freeVehicleLimit: { type: "integer", minimum: 0 },
      },
    },
    createExample: {
      name: "Basic",
      nameAr: "الأساسية",
      pricePerStudent: 10.5,
      pricePerVehicle: 100,
      features: ["Live tracking", "Parent notifications"],
      featuresAr: ["التتبع المباشر", "إشعارات أولياء الأمور"],
      freeStudentLimit: 20,
      freeVehicleLimit: 1,
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        pricePerStudent: { type: "number", minimum: 0 },
        pricePerVehicle: { type: "number", minimum: 0 },
        features: { type: "array", items: { type: "string" } },
        featuresAr: { type: "array", items: { type: "string" } },
        freeStudentLimit: { type: "integer", minimum: 0 },
        freeVehicleLimit: { type: "integer", minimum: 0 },
      },
    },
    updateExample: { pricePerStudent: 12 },
  }),
  "/api/superadmin/settings": {
    get: {
      tags: ["Super Admin / Settings"],
      summary: "Get global billing settings singleton",
      
      responses: {
        ...okResponse(envelope(ref("Settings"), examples.settings)),
        ...errorResponses([401, 403, 404]),
      },
    },
    post: {
      tags: ["Super Admin / Settings"],
      summary: "Create global billing settings singleton (409 if already exists)",
      
      requestBody: jsonBody(ref("Settings"), examples.settings),
      responses: {
        ...createdResponse(envelope(ref("Settings"), examples.settings)),
        ...errorResponses([400, 401, 403, 409]),
      },
    },
    put: {
      tags: ["Super Admin / Settings"],
      summary: "Update global billing settings singleton",
      
      requestBody: jsonBody(
        {
          type: "object",
          properties: {
            cuttingDate: { type: "string", format: "date" },
            dueDuration: { type: "integer", minimum: 0 },
            collectDate: { type: "string", format: "date" },
          },
        },
        { dueDuration: 15 }
      ),
      responses: {
        ...okResponse(envelope(ref("Settings"), examples.settings)),
        ...errorResponses([400, 401, 403, 404]),
      },
    },
    delete: {
      tags: ["Super Admin / Settings"],
      summary: "Reset global billing settings to defaults",
      
      responses: {
        ...okResponse(envelope({ type: "object" }, {})),
        ...errorResponses([401, 403]),
      },
    },
  },
  ...buildCrudPaths({
    basePath: "/api/superadmin/zones",
    tag: "Super Admin / Zones",
    resourceName: "zone",
    schemaRef: "Zone",
    example: examples.zone,
    extraListParams: [queryParam("cityId", { type: "string" }, "Filter by cityId")],
    createBodySchema: {
      type: "object",
      required: ["name", "nameAr", "cityId", "zoneType"],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string" },
        cityId: { type: "string" },
        zoneType: { type: "string", enum: ["circle", "polygon"] },
        centerOfCoverageArea: { allOf: [ref("LatLngPoint")], nullable: true },
        coverageAreaRadius: { type: "integer", minimum: 1, nullable: true },
        points: { type: "array", items: ref("LatLngPoint"), nullable: true },
      },
    },
    createExample: {
      name: "Nasr City A",
      nameAr: "مدينة نصر أ",
      cityId: "c-1",
      zoneType: "circle",
      centerOfCoverageArea: { lat: 30.0561, lng: 31.3301 },
      coverageAreaRadius: 2500,
      points: null,
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string", nullable: true },
        cityId: { type: "string" },
        zoneType: { type: "string", enum: ["circle", "polygon"] },
        centerOfCoverageArea: { allOf: [ref("LatLngPoint")], nullable: true },
        coverageAreaRadius: { type: "integer", minimum: 1, nullable: true },
        points: { type: "array", items: ref("LatLngPoint"), nullable: true },
      },
    },
    updateExample: { coverageAreaRadius: 3000 },
  }),

  // ── Organization Panel ────────────────────────────────────────────────────
  "/api/organization/login": {
    post: {
      tags: ["Organization / Auth"],
      summary: "Organization owner or sub-admin login",
      security: [],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", format: "email" },
            password: { type: "string", minLength: 1 },
          },
        },
        { email: "info@future.com", password: "password123" }
      ),
      responses: {
        ...okResponse(
          envelope(ref("AdminLoginResponse"), {
            user: {
              email: "info@future.com",
              username: "Future School",
              permissions: [{ name: "vehicles", actions: ["view", "create", "update", "delete"] }],
              rolename: "Owner",
              rolenameAr: "المالك",
            },
            token: "eyJhbGciOiJIUzI1NiIs...",
          })
        ),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/organization/dashboard": {
    get: {
      tags: ["Organization / Dashboard"],
      summary: "Get Organization dashboard summary",
      
      parameters: [
        queryParam("startDate", { type: "string", format: "date" }, "Start date (YYYY-MM-DD)"),
        queryParam("endDate", { type: "string", format: "date" }, "End date (YYYY-MM-DD)"),
        queryParam(
          "tripStatus",
          { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
          "Optional trip status filter"
        ),
      ],
      responses: {
        ...okResponse(
          envelope(ref("OrganizationDashboard"), {
            vehiclesNum: 10,
            driversNum: 12,
            coordinatorsNum: 10,
            studentsNum: 300,
            activeRides: 3,
            completedRides: 120,
            routes: 8,
            canceledRides: 4,
            morningRides: 70,
            afternoonRides: 54,
            tripsByStatus: { notStarted: 20, inProgress: 3, finished: 120, canceled: 4 },
          })
        ),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/organization/invoice": {
    get: {
      tags: ["Organization / Invoices"],
      summary: "List logged-in organization's invoices",
      
      parameters: [
        queryParam("startDate", { type: "string", format: "date" }, "Start date (YYYY-MM-DD)"),
        queryParam("endDate", { type: "string", format: "date" }, "End date (YYYY-MM-DD)"),
      ],
      responses: {
        ...okResponse(envelope({ type: "array", items: ref("Invoice") }, [examples.invoice])),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/organization/role/permissions": {
    get: {
      tags: ["Organization / Roles"],
      summary: "Get assignable Organization permissions",
      
      responses: {
        ...okResponse(
          envelope(
            { type: "array", items: ref("AssignablePermission") },
            [{ name: "vehicles", nameAr: "المركبات", actions: ["view", "create", "update", "delete"] }]
          )
        ),
        ...errorResponses([401, 403]),
      },
    },
  },
  ...buildCrudPaths({
    basePath: "/api/organization/role",
    tag: "Organization / Roles",
    resourceName: "organization role",
    schemaRef: "Role",
    example: examples.role,
    createBodySchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        nameAr: { type: "string", nullable: true },
        permissions: { type: "array", items: ref("PermissionItem") },
      },
    },
    createExample: {
      name: "Fleet Manager",
      nameAr: "مدير الأسطول",
      permissions: [{ name: "vehicles", actions: ["view", "create", "update"] }],
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        nameAr: { type: "string", nullable: true },
        permissions: { type: "array", items: ref("PermissionItem") },
      },
    },
    updateExample: { name: "Fleet Lead" },
  }),
  ...buildCrudPaths({
    basePath: "/api/organization/admin",
    tag: "Organization / Admins",
    resourceName: "organization admin",
    schemaRef: "Admin",
    example: examples.admin,
    createBodySchema: {
      type: "object",
      required: ["name", "email", "password", "roleId"],
      properties: {
        name: { type: "string" },
        email: { type: "string", format: "email" },
        password: { type: "string", minLength: 6 },
        roleId: { type: "string" },
      },
    },
    createExample: {
      name: "Hossam",
      email: "hossam@future.com",
      password: "password123",
      roleId: "r-1",
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        email: { type: "string", format: "email" },
        password: { type: "string", minLength: 6 },
        roleId: { type: "string" },
      },
    },
    updateExample: { name: "Hossam Ali" },
  }),
  "/api/organization/vehicles/types": {
    get: {
      tags: ["Organization / Vehicle Types"],
      summary: "List active vehicle types (read-only)",
      
      responses: {
        ...okResponse(
          envelope({ type: "array", items: ref("OrgVehicleType") }, [examples.orgVehicleType])
        ),
        ...errorResponses([401, 403]),
      },
    },
  },
  ...buildCrudPaths({
    basePath: "/api/organization/vehicles",
    tag: "Organization / Vehicles",
    resourceName: "vehicle",
    schemaRef: "Vehicle",
    example: examples.vehicle,
    extraListParams: [queryParam("vehicleTypeId", { type: "string" }, "Filter by vehicleTypeId")],
    createBodySchema: {
      type: "object",
      required: ["busNum", "plateNum", "maxSeats", "licenseImage", "licenseExpiryDate", "vehicleTypeId"],
      properties: {
        busNum: { type: "string" },
        plateNum: { type: "string" },
        maxSeats: { type: "integer", minimum: 1 },
        licenseImage: ref("FileUpload"),
        licenseExpiryDate: { type: "string", format: "date" },
        vehicleTypeId: { type: "string" },
        busImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    createExample: {
      busNum: "12",
      plateNum: "ABC123",
      maxSeats: 30,
      licenseExpiryDate: "2027-01-15",
      vehicleTypeId: "vt-1",
      licenseImage: examples.fileUpload("license.png"),
      busImage: examples.fileUpload("bus.png"),
    },
    updateBodySchema: {
      type: "object",
      properties: {
        busNum: { type: "string" },
        plateNum: { type: "string" },
        maxSeats: { type: "integer", minimum: 1 },
        licenseImage: { allOf: [ref("FileUpload")], nullable: true },
        licenseExpiryDate: { type: "string", format: "date" },
        vehicleTypeId: { type: "string" },
        busImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    updateExample: { maxSeats: 32 },
  }),
  ...buildCrudPaths({
    basePath: "/api/organization/drivers",
    tag: "Organization / Drivers",
    resourceName: "driver",
    schemaRef: "Driver",
    example: examples.driver,
    createBodySchema: {
      type: "object",
      required: ["name", "phone", "password", "nationalId", "licenseExpiryDate", "licenseImage"],
      properties: {
        name: { type: "string" },
        phone: { type: "string" },
        password: { type: "string", minLength: 6 },
        nationalId: { type: "string" },
        licenseExpiryDate: { type: "string", format: "date" },
        licenseImage: ref("FileUpload"),
        driverImage: { allOf: [ref("FileUpload")], nullable: true },
        nationalIdImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    createExample: {
      name: "Omar",
      phone: "+201000000001",
      password: "password123",
      nationalId: "29901011234567",
      licenseExpiryDate: "2027-06-01",
      licenseImage: examples.fileUpload("drv-lic.png"),
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        phone: { type: "string" },
        password: { type: "string", minLength: 6 },
        nationalId: { type: "string" },
        licenseExpiryDate: { type: "string", format: "date" },
        licenseImage: { allOf: [ref("FileUpload")], nullable: true },
        driverImage: { allOf: [ref("FileUpload")], nullable: true },
        nationalIdImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    updateExample: { name: "Omar Hassan" },
  }),
  ...buildCrudPaths({
    basePath: "/api/organization/coordinators",
    tag: "Organization / Coordinators",
    resourceName: "coordinator",
    schemaRef: "Coordinator",
    example: examples.coordinator,
    createBodySchema: {
      type: "object",
      required: ["name", "phone", "password", "nationalId"],
      properties: {
        name: { type: "string" },
        phone: { type: "string" },
        password: { type: "string", minLength: 6 },
        nationalId: { type: "string" },
        driverImage: { allOf: [ref("FileUpload")], nullable: true },
        nationalIdImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    createExample: {
      name: "Sara",
      phone: "+201000000002",
      password: "password123",
      nationalId: "29901011234568",
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        phone: { type: "string" },
        password: { type: "string", minLength: 6 },
        nationalId: { type: "string" },
        driverImage: { allOf: [ref("FileUpload")], nullable: true },
        nationalIdImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    updateExample: { name: "Sara Ali" },
  }),
  ...buildCrudPaths({
    basePath: "/api/organization/students",
    tag: "Organization / Students",
    resourceName: "student",
    schemaRef: "Student",
    example: examples.student,
    extraListParams: [
      queryParam("grade", { type: "string" }, "Filter by grade"),
      queryParam("classroom", { type: "string" }, "Filter by classroom"),
      queryParam("zoneId", { type: "string" }, "Filter by zoneId"),
    ],
    createBodySchema: {
      type: "object",
      description: "Creates a brand new student (person). studentCode is generated by the server.",
      required: ["name", "grade", "classroom", "zoneId", "parentNum"],
      properties: {
        name: { type: "string" },
        grade: { type: "string" },
        classroom: { type: "string" },
        zoneId: { type: "string" },
        parentNum: { type: "string" },
        studentImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    createExample: {
      name: "Ahmed",
      grade: "3",
      classroom: "A",
      zoneId: "z-1",
      parentNum: "+201200000000",
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        grade: { type: "string" },
        classroom: { type: "string" },
        zoneId: { type: "string" },
        parentNum: { type: "string" },
        studentImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    updateExample: { classroom: "B" },
  }),
  "/api/organization/students/existing": {
    get: {
      tags: ["Organization / Students"],
      summary: "Find existing students that are NOT in this organization (name or exact studentCode)",
      description:
        "Students in another organization or in none. An empty search returns an empty list. Permission: students view.",
      parameters: paginationQueryParams,
      responses: {
        ...okResponse(
          envelope({ type: "array", items: ref("ExistingStudent") }, [examples.existingStudent])
        ),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/organization/students/add-existing": {
    post: {
      tags: ["Organization / Students"],
      summary: "Add an existing student to this organization",
      description:
        "Sets the placement (grade, classroom, zone) in this organization; id, studentCode, name, studentImage and parentNum never change. A student in another organization is moved (409 if on an inProgress trip there). Permission: students create.",
      requestBody: jsonBody(
        {
          type: "object",
          required: ["studentId", "grade", "classroom", "zoneId"],
          properties: {
            studentId: { type: "string" },
            grade: { type: "string" },
            classroom: { type: "string" },
            zoneId: { type: "string" },
          },
        },
        { studentId: "s-1", grade: "5", classroom: "A", zoneId: "z-9" }
      ),
      responses: {
        ...okResponse(envelope(ref("Student"), examples.student)),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  ...buildCrudPaths({
    basePath: "/api/organization/pickup-points",
    tag: "Organization / Pickup Points",
    resourceName: "pickup point",
    schemaRef: "PickupPoint",
    example: examples.pickupPoint,
    extraListParams: [queryParam("zoneId", { type: "string" }, "Filter by zoneId")],
    createBodySchema: {
      type: "object",
      required: ["pickupPointName", "address", "lat", "lng", "zoneId"],
      properties: {
        pickupPointName: { type: "string" },
        pickupPointNameAr: { type: "string", nullable: true },
        address: { type: "string" },
        addressAr: { type: "string", nullable: true },
        lat: { type: "number", minimum: -90, maximum: 90 },
        lng: { type: "number", minimum: -180, maximum: 180 },
        zoneId: { type: "string" },
      },
    },
    createExample: {
      pickupPointName: "Gate 3",
      pickupPointNameAr: "البوابة 3",
      address: "12 Street, Nasr City",
      addressAr: "12 شارع، مدينة نصر",
      lat: 30.0561,
      lng: 31.3301,
      zoneId: "z-1",
    },
    updateBodySchema: {
      type: "object",
      properties: {
        pickupPointName: { type: "string" },
        pickupPointNameAr: { type: "string", nullable: true },
        address: { type: "string" },
        addressAr: { type: "string", nullable: true },
        lat: { type: "number", minimum: -90, maximum: 90 },
        lng: { type: "number", minimum: -180, maximum: 180 },
        zoneId: { type: "string" },
      },
    },
    updateExample: { pickupPointName: "Gate 4" },
  }),
  ...buildCrudPaths({
    basePath: "/api/organization/route",
    tag: "Organization / Routes",
    resourceName: "route",
    schemaRef: "Route",
    example: examples.route,
    createBodySchema: {
      type: "object",
      required: ["routeName", "pickupPoints"],
      properties: {
        routeName: { type: "string" },
        routeNameAr: { type: "string", nullable: true },
        pickupPoints: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["pickupPointId", "order"],
            properties: {
              pickupPointId: { type: "string" },
              order: { type: "integer", minimum: 1 },
            },
          },
        },
      },
    },
    createExample: {
      routeName: "Route 1",
      routeNameAr: "الخط 1",
      pickupPoints: [{ pickupPointId: "p-1", order: 1 }],
    },
    updateBodySchema: {
      type: "object",
      properties: {
        routeName: { type: "string" },
        routeNameAr: { type: "string", nullable: true },
        pickupPoints: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["pickupPointId", "order"],
            properties: {
              pickupPointId: { type: "string" },
              order: { type: "integer", minimum: 1 },
            },
          },
        },
      },
    },
    updateExample: { routeName: "Route 1 Updated" },
  }),
  ...buildCrudPaths({
    basePath: "/api/organization/trips",
    tag: "Organization / Trips",
    resourceName: "trip",
    schemaRef: "Trip",
    example: examples.trip,
    extraListParams: [
      queryParam(
        "status",
        { type: "string", enum: ["notStarted", "inProgress", "finished", "canceled"] },
        "Filter by derived trip status"
      ),
      queryParam("rideType", { type: "string", enum: ["morning", "afternoon"] }, "Filter by rideType"),
      queryParam("driverId", { type: "string" }, "Filter by driverId"),
      queryParam("vehicleId", { type: "string" }, "Filter by vehicleId"),
      queryParam("startDate", { type: "string", format: "date" }, "Start date (YYYY-MM-DD)"),
      queryParam("endDate", { type: "string", format: "date" }, "End date (YYYY-MM-DD)"),
    ],
    createBodySchema: {
      type: "object",
      required: [
        "rideName",
        "rideType",
        "frequency",
        "startDate",
        "startTime",
        "driverId",
        "vehicleId",
        "routeId",
      ],
      properties: {
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        frequency: { type: "string", enum: ["once", "repeat"] },
        repeatType: { type: "string", enum: ["limited", "unlimited"], nullable: true },
        startDate: { type: "string", format: "date" },
        endDate: { type: "string", format: "date", nullable: true },
        startTime: { type: "string", example: "07:00" },
        driverId: { type: "string" },
        coordinatorId: { type: "string", nullable: true },
        vehicleId: { type: "string" },
        routeId: { type: "string" },
        students: {
          type: "array",
          items: {
            type: "object",
            required: ["studentId"],
            properties: {
              studentId: { type: "string" },
              pickupPointId: { type: "string", nullable: true },
            },
          },
        },
      },
    },
    createExample: {
      rideName: "Morning Route 1",
      rideNameAr: "رحلة الصباح 1",
      rideType: "morning",
      frequency: "repeat",
      repeatType: "limited",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      startTime: "07:00",
      driverId: "d-1",
      coordinatorId: "co-1",
      vehicleId: "v-1",
      routeId: "rt-1",
      students: [{ studentId: "s-1", pickupPointId: "p-1" }],
    },
    updateBodySchema: {
      type: "object",
      properties: {
        rideName: { type: "string" },
        rideNameAr: { type: "string", nullable: true },
        rideType: { type: "string", enum: ["morning", "afternoon"] },
        frequency: { type: "string", enum: ["once", "repeat"] },
        repeatType: { type: "string", enum: ["limited", "unlimited"], nullable: true },
        startDate: { type: "string", format: "date" },
        endDate: { type: "string", format: "date", nullable: true },
        startTime: { type: "string" },
        driverId: { type: "string" },
        coordinatorId: { type: "string", nullable: true },
        vehicleId: { type: "string" },
        routeId: { type: "string" },
        students: {
          type: "array",
          items: {
            type: "object",
            required: ["studentId"],
            properties: {
              studentId: { type: "string" },
              pickupPointId: { type: "string", nullable: true },
            },
          },
        },
      },
    },
    updateExample: { startTime: "07:15" },
  }),
  "/api/organization/trips/{id}/track": {
    get: {
      tags: ["Organization / Trips"],
      summary: "Live pickup-point track for a trip (read-only)",
      parameters: [pathParam("id", "Trip UUID (trip.id)")],
      responses: {
        ...okResponse(envelope(ref("TripTrackResponse"), examples.tripTrack)),
        ...errorResponses([401, 403, 404, 409]),
      },
    },
  },
  "/api/organization/trips/{id}/alerts": {
    get: {
      tags: ["Organization / Trips"],
      summary: "Read-only alert log for a trip (newest first)",
      parameters: [
        pathParam("id", "Trip UUID (trip.id)"),
        queryParam("pickupPointId", { type: "string" }, "Filter by pickupPointId"),
      ],
      responses: {
        ...okResponse(
          envelope({ type: "array", items: ref("TripAlertItem") }, [examples.tripAlert])
        ),
        ...errorResponses([401, 403, 404]),
      },
    },
  },
  "/api/organization/zones": {
    get: {
      tags: ["Organization / Zones"],
      summary: "List zones in organization's city",
      
      parameters: paginationQueryParams,
      responses: {
        ...okResponse(paginated("Zone", examples.zone)),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/organization/zones/{id}": {
    get: {
      tags: ["Organization / Zones"],
      summary: "Get zone by ID (org's city only)",
      
      parameters: [pathParam("id")],
      responses: {
        ...okResponse(envelope(ref("Zone"), examples.zone)),
        ...errorResponses([401, 403, 404]),
      },
    },
    put: {
      tags: ["Organization / Zones"],
      summary: "Update zone (org's city only)",
      
      parameters: [pathParam("id")],
      requestBody: jsonBody(
        {
          type: "object",
          properties: {
            name: { type: "string" },
            nameAr: { type: "string", nullable: true },
            zoneType: { type: "string", enum: ["circle", "polygon"] },
            centerOfCoverageArea: { allOf: [ref("LatLngPoint")], nullable: true },
            coverageAreaRadius: { type: "integer", minimum: 1, nullable: true },
            points: { type: "array", items: ref("LatLngPoint"), nullable: true },
          },
        },
        { coverageAreaRadius: 3000 }
      ),
      responses: {
        ...okResponse(envelope(ref("Zone"), examples.zone)),
        ...errorResponses([400, 401, 403, 404]),
      },
    },
  },
  "/api/organization/profile": {
    get: {
      tags: ["Organization / Profile"],
      summary: "Get logged-in organization profile",
      
      responses: {
        ...okResponse(envelope(ref("Organization"), examples.organization)),
        ...errorResponses([401, 403, 404]),
      },
    },
  },

  // ── Driver App ────────────────────────────────────────────────────────────
  "/api/drivers/login": {
    post: {
      tags: ["Driver App / Auth"],
      summary: "Driver or coordinator login",
      security: [],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["phone", "password"],
          properties: {
            phone: { type: "string" },
            password: { type: "string", minLength: 1 },
          },
        },
        { phone: "+201000000001", password: "password123" }
      ),
      responses: {
        ...okResponse(
          envelope(ref("DriverLoginResponse"), {
            user: {
              id: "d-1",
              name: "Omar",
              phone: "+201000000001",
              image: "http://localhost:3000/uploads/drivers/drv.png",
              role: "driver",
            },
            token: "eyJhbGciOiJIUzI1NiIs...",
          })
        ),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/drivers/logout": {
    post: {
      tags: ["Driver App / Auth"],
      summary: "Logout driver/coordinator (revokes token jti)",
      
      responses: {
        ...okResponse(envelope({ type: "object" }, {})),
        ...errorResponses([401, 403]),
      },
    },
  },
  "/api/drivers/profile": {
    get: {
      tags: ["Driver App / Profile"],
      summary: "Get driver/coordinator profile",
      
      responses: {
        ...okResponse(envelope(ref("DriverProfile"), examples.driverProfile)),
        ...errorResponses([401, 403, 404]),
      },
    },
    put: {
      tags: ["Driver App / Profile"],
      summary: "Update driver/coordinator profile",
      
      requestBody: jsonBody(
        {
          type: "object",
          properties: {
            name: { type: "string" },
            phone: { type: "string" },
            password: { type: "string", minLength: 6 },
            image: { allOf: [ref("FileUpload")], nullable: true },
          },
        },
        { name: "Omar Hassan" }
      ),
      responses: {
        ...okResponse(envelope(ref("DriverProfile"), examples.driverProfile)),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  "/api/drivers/trips": {
    get: {
      tags: ["Driver App / Trips"],
      summary: "List assigned active/upcoming trip runs",
      
      parameters: [
        queryParam("startDate", { type: "string", format: "date" }, "Start date (YYYY-MM-DD)"),
        queryParam("endDate", { type: "string", format: "date" }, "End date (YYYY-MM-DD)"),
      ],
      responses: {
        ...okResponse(
          envelope({ type: "array", items: ref("DriverTripListItem") }, [examples.driverTripItem])
        ),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/drivers/trips/{id}": {
    get: {
      tags: ["Driver App / Trips"],
      summary: "Get assigned trip run details (by trip_run.id)",
      
      parameters: [pathParam("id", "Trip run UUID (trip_run.id)")],
      responses: {
        ...okResponse(envelope(ref("DriverTripDetail"), examples.driverTripDetail)),
        ...errorResponses([401, 403, 404]),
      },
    },
  },
  "/api/drivers/trips/{id}/track": {
    get: {
      tags: ["Driver App / Trips"],
      summary: "Get live pickup-point track for a trip run",
      parameters: [pathParam("id", "Trip run UUID (trip_run.id)")],
      responses: {
        ...okResponse(envelope(ref("TripTrackResponse"), examples.tripTrack)),
        ...errorResponses([401, 403, 404, 409]),
      },
    },
  },
  "/api/drivers/trips/{id}/alerts": {
    get: {
      tags: ["Driver App / Trips"],
      summary: "List stored alerts for a trip run (newest first)",
      parameters: [
        pathParam("id", "Trip run UUID (trip_run.id)"),
        queryParam("pickupPointId", { type: "string" }, "Filter by pickupPointId"),
      ],
      responses: {
        ...okResponse(
          envelope({ type: "array", items: ref("TripAlertItem") }, [examples.tripAlert])
        ),
        ...errorResponses([401, 403, 404]),
      },
    },
  },
  "/api/drivers/trip/start": {
    post: {
      tags: ["Driver App / Trips"],
      summary: "Start a trip run (notStarted -> inProgress, sets stop 1 approaching)",
      
      requestBody: jsonBody(
        {
          type: "object",
          required: ["tripId"],
          properties: { tripId: { type: "string", description: "trip_run.id" } },
        },
        { tripId: "run-1" }
      ),
      responses: {
        ...okResponse(
          envelope(ref("TripRun"), {
            id: "run-1",
            status: "inProgress",
            startedAt: "2026-12-01T05:01:00Z",
            currentPickupPointId: "p-1",
          })
        ),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  "/api/drivers/trip/pickup-point/arrive": {
    post: {
      tags: ["Driver App / Trips"],
      summary: "Check in arrived at current approaching pickup point",
      requestBody: jsonBody(
        {
          type: "object",
          required: ["tripId", "pickupPointId"],
          properties: {
            tripId: { type: "string", description: "trip_run.id" },
            pickupPointId: { type: "string" },
          },
        },
        { tripId: "run-1", pickupPointId: "p-2" }
      ),
      responses: {
        ...okResponse(envelope(ref("PickupPointArriveResponse"), examples.arriveResponse)),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  "/api/drivers/trip/pickup-point/complete": {
    post: {
      tags: ["Driver App / Trips"],
      summary: "Complete current arrived pickup point and advance next stop to approaching",
      requestBody: jsonBody(
        {
          type: "object",
          required: ["tripId", "pickupPointId"],
          properties: {
            tripId: { type: "string", description: "trip_run.id" },
            pickupPointId: { type: "string" },
          },
        },
        { tripId: "run-1", pickupPointId: "p-2" }
      ),
      responses: {
        ...okResponse(envelope(ref("PickupPointCompleteResponse"), examples.completeResponse)),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  "/api/drivers/trip/end": {
    post: {
      tags: ["Driver App / Trips"],
      summary: "End a trip run (inProgress -> finished)",
      
      requestBody: jsonBody(
        {
          type: "object",
          required: ["tripId"],
          properties: { tripId: { type: "string", description: "trip_run.id" } },
        },
        { tripId: "run-1" }
      ),
      responses: {
        ...okResponse(
          envelope(ref("TripRun"), {
            id: "run-1",
            status: "finished",
            endedAt: "2026-12-01T06:10:00Z",
          })
        ),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  "/api/drivers/trip/history": {
    get: {
      tags: ["Driver App / Trips"],
      summary: "List finished and canceled trip runs (newest first)",
      
      parameters: [
        queryParam("page", { type: "integer", minimum: 1, default: 1 }, "Page number"),
        queryParam("limit", { type: "integer", minimum: 1, maximum: 100, default: 20 }, "Page size"),
        queryParam("startDate", { type: "string", format: "date" }, "Start date (YYYY-MM-DD)"),
        queryParam("endDate", { type: "string", format: "date" }, "End date (YYYY-MM-DD)"),
      ],
      responses: {
        ...okResponse(paginated("DriverTripHistoryItem", examples.driverTripHistory)),
        ...errorResponses([400, 401, 403]),
      },
    },
  },

  // ── Parent App ────────────────────────────────────────────────────────────
  "/api/parents/signup": {
    post: {
      tags: ["Parent App / Auth"],
      summary: "Parent sign up with one or more student codes",
      security: [],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["name", "phone", "password", "studentCodes"],
          properties: {
            name: { type: "string" },
            phone: { type: "string", description: "Unique among parents" },
            password: { type: "string", minLength: 6 },
            studentCodes: { type: "array", minItems: 1, items: { type: "string" } },
            ...parentDeviceAuthProperties,
          },
        },
        { name: "Hassan", phone: "+201222222222", password: "123456", studentCodes: ["STU-0001"] }
      ),
      responses: {
        ...createdResponse(
          envelope(ref("ParentLoginResponse"), { user: examples.parentUser, token: "eyJhbGciOiJIUzI1NiIs..." })
        ),
        ...errorResponses([400, 409]),
      },
    },
  },
  "/api/parents/login": {
    post: {
      tags: ["Parent App / Auth"],
      summary: "Parent login",
      security: [],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["phone", "password"],
          properties: {
            phone: { type: "string" },
            password: { type: "string", minLength: 1 },
            ...parentDeviceAuthProperties,
          },
        },
        { phone: "+201222222222", password: "123456" }
      ),
      responses: {
        ...okResponse(
          envelope(ref("ParentLoginResponse"), { user: examples.parentUser, token: "eyJhbGciOiJIUzI1NiIs..." })
        ),
        ...errorResponses([400, 401]),
      },
    },
  },
  "/api/parents/logout": {
    post: {
      tags: ["Parent App / Auth"],
      summary: "Logout parent (revokes token jti)",
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                fcmToken: {
                  ...fcmTokenProperty,
                  "x-extension": true,
                  description:
                    "Not in contract v2. Optional: deletes this parent's device with this FCM token, so the phone stops receiving pushes.",
                },
              },
            },
            example: { fcmToken: "dGhpcyBpcyBhbiBGQ00gdG9rZW4..." },
          },
        },
      },
      responses: {
        ...okResponse(envelope({ type: "object" }, {})),
        ...errorResponses([401, 403]),
      },
    },
  },
  "/api/parents/devices": {
    put: {
      tags: ["Parent App / Devices"],
      summary: "Register or refresh this phone's FCM token (extension)",
      description:
        "Not in contract v2. Upsert by token: a new token is created; an existing token is refreshed and moved to the calling parent (one phone, one account). Call it whenever Firebase rotates the token. language defaults to ar on create and is kept when omitted on update.",
      "x-extension": true,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["token", "platform"],
          properties: {
            token: fcmTokenProperty,
            platform: { type: "string", enum: ["android", "ios"] },
            language: { type: "string", enum: ["ar", "en"], description: "Push text language" },
          },
        },
        { token: "dGhpcyBpcyBhbiBGQ00gdG9rZW4...", platform: "android", language: "ar" }
      ),
      responses: {
        ...okResponse(envelope({ type: "object" }, {})),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/parents/profile": {
    get: {
      tags: ["Parent App / Profile"],
      summary: "Get parent profile",
      responses: {
        ...okResponse(envelope(ref("ParentUser"), examples.parentUser)),
        ...errorResponses([401, 403, 404]),
      },
    },
    put: {
      tags: ["Parent App / Profile"],
      summary: "Update parent profile",
      requestBody: jsonBody(
        {
          type: "object",
          properties: {
            name: { type: "string" },
            phone: { type: "string" },
            password: { type: "string", minLength: 6 },
            image: { allOf: [ref("FileUpload")], nullable: true },
          },
        },
        { name: "Hassan Ali" }
      ),
      responses: {
        ...okResponse(envelope(ref("ParentUser"), examples.parentUser)),
        ...errorResponses([400, 401, 403, 404, 409]),
      },
    },
  },
  "/api/parents/children": {
    get: {
      tags: ["Parent App / Children"],
      summary: "List the children linked to this parent",
      responses: {
        ...okResponse(envelope({ type: "array", items: ref("ParentChild") }, [examples.parentChild])),
        ...errorResponses([401, 403]),
      },
    },
    post: {
      tags: ["Parent App / Children"],
      summary: "Link more children by student code",
      requestBody: jsonBody(
        {
          type: "object",
          required: ["studentCodes"],
          properties: {
            studentCodes: { type: "array", minItems: 1, items: { type: "string" } },
          },
        },
        { studentCodes: ["STU-0003"] }
      ),
      responses: {
        ...okResponse(envelope({ type: "array", items: ref("ParentChild") }, [examples.parentChild])),
        ...errorResponses([400, 401, 403, 409]),
      },
    },
  },
  "/api/parents/children/{studentId}": {
    delete: {
      tags: ["Parent App / Children"],
      summary: "Unlink a child from this parent (the student is not deleted)",
      parameters: [pathParam("studentId", "Student UUID")],
      responses: {
        ...okResponse(envelope({ type: "object" }, {})),
        ...errorResponses([401, 403, 404]),
      },
    },
  },
  "/api/parents/home": {
    get: {
      tags: ["Parent App / Home"],
      summary: "Trips per child with every pickup point status (optionally filtered by date)",
      parameters: [
        queryParam("date", { type: "string", format: "date" }, "Optional date filter (YYYY-MM-DD)"),
      ],
      responses: {
        ...okResponse(envelope(ref("ParentHome"), examples.parentHome)),
        ...errorResponses([400, 401, 403]),
      },
    },
  },
  "/api/parents/notifications": {
    get: {
      tags: ["Parent App / Notifications"],
      summary: "Stored parent notifications, newest first",
      parameters: [
        queryParam("studentId", { type: "string" }, "Only this child's notifications (404 if not linked)"),
        queryParam("page", { type: "integer", minimum: 1, default: 1 }, "Page number"),
        queryParam("limit", { type: "integer", minimum: 1, maximum: 100, default: 20 }, "Page size"),
      ],
      responses: {
        ...okResponse(paginated("ParentNotification", examples.parentNotification)),
        ...errorResponses([400, 401, 403, 404]),
      },
    },
  },
};

// Contract v2 §2.8: DELETE removes the student from this organization only.
{
  const studentItem = paths["/api/organization/students/{id}"] as Record<string, Record<string, unknown>>;
  studentItem.delete!.summary = "Remove student from this organization (the person and studentCode stay)";
  studentItem.delete!.description =
    "Sets organizationId, grade, classroom and zoneId to null. 409 while the student is on an active (not finished or canceled) trip of this organization.";
  studentItem.put!.summary = "Update student placement and personal data (studentCode cannot change)";
}

const openApiDoc: JsonObject = {
  openapi: "3.0.3",
  info: {
    title: "Kidsero API",
    version: "2.0.0",
    description: "Multi-tenant school-bus and trip management backend API.",
  },
  servers: [
    {
      url: "{baseUrl}",
      variables: {
        baseUrl: {
          default: "http://localhost:3000",
        },
      },
    },
  ],
  tags: [
    { name: "Super Admin" },
    { name: "Organization" },
    { name: "Driver App" },
    { name: "Parent App" },
  ],
  paths,
  components,
};

// ── Express Router Introspection (Express 5 / router@2) ──────────────────
function collectExpressRoutes(
  stack: Array<{
    route?: { path: string; methods: Record<string, boolean> };
    name?: string;
    handle?: { stack?: unknown[] };
    rawPath?: string | string[];
  }>,
  prefix = "",
  out: Set<string> = new Set()
): Set<string> {
  for (const layer of stack) {
    if (layer.route) {
      const routePath = layer.route.path === "/" ? "" : layer.route.path;
      const fullPath = `${prefix}${routePath}`.replace(/:([a-zA-Z0-9_]+)/g, "{$1}");
      for (const [method, enabled] of Object.entries(layer.route.methods)) {
        if (enabled && fullPath.startsWith("/api/")) {
          out.add(`${method.toUpperCase()} ${fullPath}`);
        }
      }
    } else if (layer.handle?.stack) {
      const raw = Array.isArray(layer.rawPath) ? layer.rawPath[0] : layer.rawPath;
      const seg = !raw || raw === "/" ? "" : raw;
      collectExpressRoutes(
        layer.handle.stack as typeof stack,
        `${prefix}${seg}`,
        out
      );
    }
  }
  return out;
}

// Auto-assign panel-specific security scheme to every endpoint unless explicitly overridden (e.g. security: [] on /login)
for (const [p, pathItem] of Object.entries(paths)) {
  const panelSecurity = securityForPath(p);
  for (const op of Object.values(pathItem as Record<string, Record<string, unknown>>)) {
    if (
      op.security === undefined ||
      op.security === securedSuperAdmin ||
      op.security === securedOrg ||
      op.security === securedDriver ||
      op.security === securedParent
    ) {
      op.security = panelSecurity;
    } else if (Array.isArray(op.security) && op.security.length > 0 && "secured" in (op.security[0] as Record<string, unknown>)) {
      op.security = panelSecurity;
    }
  }
}

async function main() {
  const outPath = path.resolve(process.cwd(), "docs", "openapi.json");
  await fs.promises.writeFile(outPath, JSON.stringify(openApiDoc, null, 2) + "\n", "utf8");

  // Validate OpenAPI 3.0.3 compliance
  await SwaggerParser.validate(outPath);

  // Compare Express routes vs OpenAPI routes
  const routerStack = (app as unknown as { router?: { stack?: unknown[] }; _router?: { stack?: unknown[] } });
  const stack = (routerStack.router?.stack ?? routerStack._router?.stack ?? []) as Parameters<typeof collectExpressRoutes>[0];
  const expressRoutes = collectExpressRoutes(stack);

  const openApiRoutes = new Set<string>();
  const countsByPanel = { superadmin: 0, organization: 0, drivers: 0, parents: 0 };

  for (const [p, methodsObj] of Object.entries(paths)) {
    for (const m of Object.keys(methodsObj as Record<string, unknown>)) {
      const key = `${m.toUpperCase()} ${p}`;
      openApiRoutes.add(key);
      if (p.startsWith("/api/superadmin")) countsByPanel.superadmin++;
      else if (p.startsWith("/api/organization")) countsByPanel.organization++;
      else if (p.startsWith("/api/drivers")) countsByPanel.drivers++;
      else if (p.startsWith("/api/parents")) countsByPanel.parents++;
    }
  }

  const missing = [...expressRoutes].filter((r) => !openApiRoutes.has(r));
  const extra = [...openApiRoutes].filter((r) => !expressRoutes.has(r));

  console.log("OpenAPI 3.0.3 validation: PASSED");
  console.log("Endpoint counts:", countsByPanel, "Total:", openApiRoutes.size);
  console.log("Missing from OpenAPI:", missing);
  console.log("Extra in OpenAPI:", extra);

  if (missing.length > 0 || extra.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("OpenAPI generation/validation failed:", err);
  process.exit(1);
});
