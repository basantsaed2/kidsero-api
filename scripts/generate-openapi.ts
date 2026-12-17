import fs from "node:fs";
import path from "node:path";
import SwaggerParser from "@apidevtools/swagger-parser";
import app from "../src/app";
import { MAX_IMPORT_ROWS, importRowSchemas } from "../src/modules/imports/imports.schema";
import { XLSX_MIME } from "../src/modules/imports/imports.workbook";
import { z } from "zod";
import { createAbonehSchema, updateAbonehSchema } from "../src/modules/aboneh/aboneh-organizations.schema";
import { createAbonehSubscriptionSchema, rejectSubscriptionRequestSchema } from "../src/modules/aboneh/aboneh-subscriptions.schema";
import { addDriverRevenueSchema } from "../src/modules/driver-wallets/driver-wallets.service";
import { createRideOfferReplySchema, createRideOfferSchema } from "../src/modules/ride-offers/ride-offers.schema";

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
    413: "Request body is too large",
    422: "Idempotency-Key reused with a different request",
    502: "Payment provider is unavailable",
    503: "Payment secrets are not configured, or the provider could not be reached",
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

const alternativePhoneProperty: JsonObject = {
  type: "string",
  nullable: true,
  description: "Contact only (contract v1.6 §16): not unique, never a login; the same value as phone → 400",
};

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

/** Public payment-provider callbacks (HMAC-signed, no bearer token). */
const securedNone: JsonObject[] = [];

function securityForPath(p: string) {
  if (p.startsWith("/api/payments")) return securedNone;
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
  organizationAccount: {
    id: "adm-1",
    name: "Sara Ahmed",
    email: "sara@school.com",
    isOwner: false,
    roleId: "r-1",
    roleName: "Supervisor",
    roleNameAr: "مشرف",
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
    parentNum2: "+201233333333",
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
    note: "Paid in two transfers.",
  },
  driverProfile: {
    id: "d-1",
    name: "Omar",
    phone: "+201000000001",
    nationalId: "29901011234567",
    image: "http://localhost:3000/uploads/drivers/drv.png",
    role: "driver",
    organizationName: "Future School",
    organization: { id: "o-1", name: "Future School", nameAr: "مدرسة المستقبل", logo: "http://localhost:3000/uploads/organizations/logo.png" },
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
  parentProfile: { id: "pr-1", name: "Hassan", phone: "+201222222222", image: null, alternativePhone: "+201233333333" },
  parentChild: {
    id: "s-1",
    name: "Ahmed",
    studentCode: "STU-0001",
    image: "http://localhost:3000/uploads/students/s1.png",
    grade: "3",
    classroom: "A",
    organizationName: "Future School",
    organizationNameAr: "مدرسة المستقبل",
    organization: { id: "o-1", name: "Future School", nameAr: "مدرسة المستقبل", logo: "http://localhost:3000/uploads/organizations/logo.png" },
    pickupPointId: "p-3",
  },
  parentHome: {
    children: [
      {
        id: "s-1",
        name: "Ahmed",
        studentCode: "STU-0001",
        image: "http://localhost:3000/uploads/students/s1.png",
        organization: { id: "o-1", name: "Future School", nameAr: "مدرسة المستقبل", logo: "http://localhost:3000/uploads/organizations/logo.png" },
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
    OrganizationAccount: {
      type: "object",
      description: "Extension (not in contract v2): the logged-in organization user's own account. Owner: isOwner true and role fields null.",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        email: { type: "string", format: "email" },
        isOwner: { type: "boolean" },
        roleId: { type: "string", nullable: true },
        roleName: { type: "string", nullable: true },
        roleNameAr: { type: "string", nullable: true },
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
        "parentNum2",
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
        parentNum2: {
          type: "string",
          nullable: true,
          description: "Extension: the number typed by the school; when empty, the alternative phone of the first linked parent who saved one; else null",
        },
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
    ParentProfile: {
      allOf: [
        ref("ParentUser"),
        { type: "object", required: ["alternativePhone"], properties: { alternativePhone: { type: "string", nullable: true } } },
      ],
    },
    ParentLoginResponse: {
      type: "object",
      required: ["user", "token"],
      properties: {
        user: ref("ParentUser"),
        token: { type: "string" },
      },
    },
    OrganizationBrand: {
      type: "object",
      required: ["id", "name", "nameAr", "logo"],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        nameAr: { type: "string" },
        logo: { type: "string", format: "uri", nullable: true },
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
        "organization",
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
        organization: { nullable: true, allOf: [ref("OrganizationBrand")], description: "The child's school; null when the child is in no school" },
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
            required: ["id", "name", "studentCode", "image", "organization", "trips"],
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              studentCode: { type: "string" },
              image: { type: "string", format: "uri", nullable: true },
              organization: { nullable: true, allOf: [ref("OrganizationBrand")], description: "The child's school; null when the child is in no school" },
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
      required: ["id", "name", "phone", "nationalId", "image", "role", "organizationName", "organization"],
      properties: {
        id: { type: "string", readOnly: true },
        name: { type: "string" },
        phone: { type: "string" },
        nationalId: { type: "string", readOnly: true },
        image: { type: "string", format: "uri", nullable: true, readOnly: true },
        role: { type: "string", enum: ["driver", "coordinator"], readOnly: true },
        organizationName: { type: "string", readOnly: true },
        organization: ref("OrganizationBrand"),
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
        "note",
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
        note: { type: "string", nullable: true, maxLength: 1000, readOnly: true, description: "v1.6 §18: set by the super admin when the invoice is generated" },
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
            parentsNum: { type: "integer", description: "Contract v1.3 §5.1" },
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
              parentsNum: 40,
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
      description: "The JSON body is optional (contract v1.6 §18).",
      requestBody: {
        ...jsonBody(
          { type: "object", properties: { note: { type: "string", nullable: true, maxLength: 1000 } } },
          { note: "Paid in two transfers." }
        ),
        required: false,
      },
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
        "planId",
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
        planId: { type: "string", minLength: 1, description: "Required (contract v1.4 §10); missing or unknown → 400 field planId" },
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
        planId: { type: "string", minLength: 1, description: "Optional; null → 400 (contract v1.4 §10)" },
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
  "/api/superadmin/plan/select": {
    get: {
      tags: ["Super Admin / Plans"],
      summary: "Plans for the organization dropdown (contract v1.4 §10)",
      description: "Every plan as { id, name, nameAr }, not paginated. Permission: plans view (the same as the plan resource; a role that manages organizations also needs plans view to fill the dropdown). Registered before /plan/{id}.",
      responses: {
        ...okResponse(
          envelope(
            {
              type: "array",
              items: {
                type: "object",
                required: ["id", "name", "nameAr"],
                properties: { id: { type: "string" }, name: { type: "string" }, nameAr: { type: "string" } },
              },
            },
            [{ id: "pl-1", name: "Basic", nameAr: "الأساسية" }]
          )
        ),
        ...errorResponses([401, 403]),
      },
    },
  },
  "/api/superadmin/subscribers": {
    get: {
      tags: ["Super Admin / Subscribers"],
      summary: "List subscribed organizations with their plan and organizations without a plan",
      description: "Returns both organizations that have a plan (with their plan details) and organizations without a plan (`planId = null`). Permission: plans view (contract v1.5 §13).",
      responses: {
        ...okResponse(
          envelope(
            {
              type: "object",
              required: ["subscribers", "organizationsWithoutPlan"],
              properties: {
                subscribers: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["id", "name", "nameAr", "email", "phone", "logo", "status", "plan"],
                    properties: {
                      id: { type: "string" },
                      name: { type: "string" },
                      nameAr: { type: "string" },
                      email: { type: "string" },
                      phone: { type: "string" },
                      logo: { type: "string", nullable: true },
                      status: { type: "string", enum: ["active", "inActive"] },
                      plan: { allOf: [ref("Plan")], nullable: true },
                    },
                  },
                },
                organizationsWithoutPlan: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["id", "name", "nameAr", "email", "phone", "logo", "status"],
                    properties: {
                      id: { type: "string" },
                      name: { type: "string" },
                      nameAr: { type: "string" },
                      email: { type: "string" },
                      phone: { type: "string" },
                      logo: { type: "string", nullable: true },
                      status: { type: "string", enum: ["active", "inActive"] },
                    },
                  },
                },
              },
            },
            {
              subscribers: [
                {
                  id: "org-1",
                  name: "Green School",
                  nameAr: "مدرسة الخضراء",
                  email: "info@greenschool.com",
                  phone: "+201000000000",
                  logo: null,
                  status: "active",
                  plan: {
                    id: "p1",
                    name: "Basic",
                    nameAr: "الأساسية",
                    pricePerStudent: 10.5,
                    pricePerVehicle: 100,
                    features: ["Live tracking"],
                    featuresAr: ["التتبع المباشر"],
                    freeStudentLimit: 20,
                    freeVehicleLimit: 1,
                  },
                },
              ],
              organizationsWithoutPlan: [
                {
                  id: "org-2",
                  name: "New School",
                  nameAr: "المدرسة الجديدة",
                  email: "info@newschool.com",
                  phone: "+201111111111",
                  logo: null,
                  status: "active",
                },
              ],
            }
          )
        ),
        ...errorResponses([401, 403]),
      },
    },
  },
  "/api/superadmin/subscribers/plans": {
    get: {
      tags: ["Super Admin / Subscribers"],
      summary: "Plans for the subscriber assign-plan dropdown",
      description: "Every plan as { id, name, nameAr }, not paginated. Permission: subscribers view.",
      responses: {
        ...okResponse(
          envelope(
            {
              type: "array",
              items: {
                type: "object",
                required: ["id", "name", "nameAr"],
                properties: { id: { type: "string" }, name: { type: "string" }, nameAr: { type: "string" } },
              },
            },
            [{ id: "pl-1", name: "Basic", nameAr: "الأساسية" }]
          )
        ),
        ...errorResponses([401, 403]),
      },
    },
  },
  "/api/superadmin/subscribers/assign-plan": {
    post: {
      tags: ["Super Admin / Subscribers"],
      summary: "Assign a plan to an organization",
      description: "Assigns or updates an organization's plan. Permission: subscribers update.",
      requestBody: jsonBody(
        {
          type: "object",
          required: ["organizationId", "planId"],
          additionalProperties: false,
          properties: {
            organizationId: { type: "string" },
            planId: { type: "string" },
          },
        },
        { organizationId: "org-2", planId: "p1" }
      ),
      responses: {
        ...okResponse(
          envelope(
            {
              type: "object",
              required: ["id", "name", "nameAr", "email", "phone", "logo", "status", "plan"],
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                nameAr: { type: "string" },
                email: { type: "string" },
                phone: { type: "string" },
                logo: { type: "string", nullable: true },
                status: { type: "string", enum: ["active", "inActive"] },
                plan: { allOf: [ref("Plan")], nullable: true },
              },
            },
            {
              id: "org-2",
              name: "New School",
              nameAr: "المدرسة الجديدة",
              email: "info@newschool.com",
              phone: "+201111111111",
              logo: null,
              status: "active",
              plan: {
                id: "p1",
                name: "Basic",
                nameAr: "الأساسية",
                pricePerStudent: 10.5,
                pricePerVehicle: 100,
                features: ["Live tracking"],
                featuresAr: ["التتبع المباشر"],
                freeStudentLimit: 20,
                freeVehicleLimit: 1,
              },
            }
          )
        ),
        ...errorResponses([400, 401, 403, 404]),
      },
    },
  },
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
        parentNum2: { type: "string", nullable: true, description: "Extension: optional second parent phone; null clears it" },
        studentImage: { allOf: [ref("FileUpload")], nullable: true },
      },
    },
    createExample: {
      name: "Ahmed",
      grade: "3",
      classroom: "A",
      zoneId: "z-1",
      parentNum: "+201200000000",
      parentNum2: "+201233333333",
    },
    updateBodySchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        grade: { type: "string" },
        classroom: { type: "string" },
        zoneId: { type: "string" },
        parentNum: { type: "string" },
        parentNum2: { type: "string", nullable: true, description: "Extension: optional second parent phone; null clears it" },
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
    put: {
      tags: ["Organization / Profile"],
      summary: "Edit the organization profile (owner only, extension)",
      description:
        "Not in contract v2 (§2.11 defines only GET). Owner token only: a sub-admin gets 403 whatever the body. All fields optional. " +
        "logo is a FileUpload (§0.6): omitted or null keeps the current logo; a FileUpload replaces it and the old file is deleted after the save. " +
        "password (min 6) requires currentPassword (missing → 400, wrong → 400 \"Current password is incorrect\"); it is hashed and never returned; the current token stays valid. " +
        "email, status, planId, cityId, countryId, orgTypeId, orgCollectCash, cuttingDate, dueDuration and collectDate cannot be changed here → 400 with errors[].field = that key; unknown keys → 400. " +
        "The owner's login email is changed with PUT /api/organization/account. Response: the updated profile, same shape as GET.",
      "x-extension": true,
      requestBody: jsonBody(
        {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1 },
            nameAr: { type: "string", minLength: 1 },
            phone: { type: "string", minLength: 1 },
            address: { type: "string", minLength: 1 },
            addressAr: { type: "string", minLength: 1 },
            logo: { allOf: [ref("FileUpload")], nullable: true },
            password: { type: "string", minLength: 6, writeOnly: true },
            currentPassword: { type: "string", writeOnly: true, description: "Required when password is sent" },
          },
        },
        { name: "Future School", phone: "+201000000000" }
      ),
      responses: {
        ...okResponse(envelope(ref("Organization"), examples.organization)),
        ...errorResponses([400, 401, 403, 404]),
      },
    },
  },
  "/api/organization/account": {
    get: {
      tags: ["Organization / Account"],
      summary: "The logged-in user's own account (extension)",
      description:
        "Not in contract v2. Owner token → the organization's login account (isOwner true, role fields null); sub-admin → its own admins row. Never contains a password. No permission needed.",
      "x-extension": true,
      responses: {
        ...okResponse(envelope(ref("OrganizationAccount"), examples.organizationAccount)),
        ...errorResponses([401, 403, 404]),
      },
    },
    put: {
      tags: ["Organization / Account"],
      summary: "Edit the logged-in user's own account (extension)",
      description:
        "Not in contract v2. Only the caller's own account (from the token). Sub-admin: name, email, password. Owner: email and password (name → 400; the organization name is edited with PUT /profile). " +
        "email must be unique across organizations and admins (409). roleId, organizationId and id → 400 (never changeable here). " +
        "password (min 6) requires currentPassword (missing → 400, wrong → 400 \"Current password is incorrect\"); the current token stays valid. The response never contains a password.",
      "x-extension": true,
      requestBody: jsonBody(
        {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, description: "Sub-admin only" },
            email: { type: "string", format: "email" },
            password: { type: "string", minLength: 6, writeOnly: true },
            currentPassword: { type: "string", writeOnly: true, description: "Required when password is sent" },
          },
        },
        { email: "admin@school.com", password: "newSecret1", currentPassword: "oldSecret1" }
      ),
      responses: {
        ...okResponse(envelope(ref("OrganizationAccount"), examples.organizationAccount)),
        ...errorResponses([400, 401, 403, 404, 409]),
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
      summary: "List all assigned trip runs",
      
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
      summary: "Parent sign up (children are linked later with POST /children)",
      security: [],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["name", "phone", "password"],
          properties: {
            name: { type: "string" },
            phone: { type: "string", description: "Unique among parents; the only login" },
            alternativePhone: alternativePhoneProperty,
            password: { type: "string", minLength: 6 },
            ...parentDeviceAuthProperties,
          },
        },
        { name: "Hassan", phone: "+201222222222", alternativePhone: "+201233333333", password: "123456" }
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
        ...okResponse(envelope(ref("ParentProfile"), examples.parentProfile)),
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
            alternativePhone: alternativePhoneProperty,
            password: { type: "string", minLength: 6 },
            image: { allOf: [ref("FileUpload")], nullable: true },
          },
        },
        { name: "Hassan Ali" }
      ),
      responses: {
        ...okResponse(envelope(ref("ParentProfile"), examples.parentProfile)),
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
      summary: "Link children by student code, with a photo of each child",
      description:
        "Contract §4.5: the only way to link a child. Each photo (jpeg, jpg or png, at most 5 MB) becomes the student image, replaces the previous one, and is what POST /api/financial/pay/scan shows. Unknown or repeated code, or a missing photo → 400; already linked → 409. Nothing is linked when one child fails.",
      requestBody: jsonBody(
        {
          type: "object",
          required: ["students"],
          properties: {
            students: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["studentCode", "studentImage"],
                properties: { studentCode: { type: "string" }, studentImage: ref("FileUpload") },
              },
            },
          },
        },
        { students: [{ studentCode: "STU-0003", studentImage: { fileName: "mona.jpg", mimeType: "image/jpeg", base64: "..." } }] }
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

// ── Contract v1.3 Phase 1: parent plans, subscriptions, Paymob payments ────
{
  const schemas = components.schemas as JsonObject;
  const money = (description?: string): JsonObject => ({
    type: "number",
    multipleOf: 0.01,
    ...(description ? { description } : {}),
  });

  const parentPlanExample = {
    id: "pp1",
    name: "Pro",
    nameAr: "برو",
    description: "Wallet, purchase control, and live bus tracking",
    descriptionAr: "المحفظة والتحكم في المشتريات وتتبع الحافلة",
    price: 100,
    durationDays: 30,
    includesFinancial: true,
    includesTracking: true,
    status: "active",
  };
  const { status: _s, ...parentPlanPublicExample } = parentPlanExample;
  const subscriptionExample = {
    id: "sub1",
    parentPlanId: "pp1",
    planName: "Pro",
    planNameAr: "برو",
    price: 100,
    status: "active",
    includesFinancial: true,
    includesTracking: true,
    startDate: "2026-12-07",
    endDate: "2027-01-06",
  };
  const adminParentExample = {
    id: "pr1",
    name: "Hassan",
    phone: "+201222222222", alternativePhone: "+201233333333",
    image: null,
    wallet: { amount: 50 },
    children: [
      { id: "s1", name: "Ahmed", studentCode: "STU-0001", walletBalance: 50, organizationName: "Future School", organizationNameAr: "مدرسة المستقبل" },
    ],
    subscription: {
      parentPlanId: "pp1",
      planName: "Pro",
      planNameAr: "برو",
      status: "active",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      includesFinancial: true,
      includesTracking: true,
    },
  };
  const adminStudentExample = {
    id: "s1",
    name: "Ahmed",
    studentCode: "STU-0001",
    grade: "G5",
    classroom: "A",
    parentNum: "+201222222222",
    studentImage: null,
    walletBalance: 50,
    zoneId: "z1",
    zoneName: "Maadi",
    zoneNameAr: "المعادي",
    organizationId: "org1",
    organizationName: "Future School",
    organizationNameAr: "مدرسة المستقبل",
    organization: { id: "org1", name: "Future School", nameAr: "مدرسة المستقبل", logo: null, status: "active" },
  };
  const paymentExample = {
    id: "6f1c2b9e-1d3a-4c55-9a51-0d6f4b7f0a11",
    paymentReference: "6f1c2b9e-1d3a-4c55-9a51-0d6f4b7f0a11",
    purpose: "wallet",
    parentPlanId: null,
    studentId: "s1",
    amount: 100,
    currency: "EGP",
    status: "processing",
    claimed: false,
    paymentMethodId: "pm-card",
    paymentMethod: { id: "pm-card", name: "Card gateway", type: "integration" },
    rejectReason: null,
    decidedAt: null,
    createdAt: "2026-12-07T09:00:00Z",
    paidAt: null,
  };

  const planProps: JsonObject = {
    name: { type: "string", minLength: 1 },
    nameAr: { type: "string", minLength: 1 },
    description: { type: "string", minLength: 1 },
    descriptionAr: { type: "string", minLength: 1 },
    price: { ...money("Greater than 0, at most 2 decimals"), exclusiveMinimum: true, minimum: 0 },
    durationDays: { type: "integer", minimum: 1 },
    includesFinancial: { type: "boolean", description: "Wallet, products, blocks, purchase history, bracelet pay" },
    includesTracking: { type: "boolean", description: "Live location and live trip status for the parent" },
    status: { type: "string", enum: ["active", "inActive"], description: "Parents only see active plans" },
  };
  const planRequired = Object.keys(planProps);

  schemas.ParentPlan = {
    type: "object",
    required: ["id", ...planRequired],
    properties: { id: { type: "string", readOnly: true }, ...planProps },
  };
  const { status: _ps, ...publicPlanProps } = planProps;
  schemas.ParentPlanPublic = {
    type: "object",
    required: ["id", ...planRequired.filter((k) => k !== "status")],
    properties: { id: { type: "string" }, ...publicPlanProps },
  };
  const subscriptionCore: JsonObject = {
    parentPlanId: { type: "string", nullable: true, description: "Null only if the plan was deleted later (the snapshot stays)" },
    planName: { type: "string" },
    planNameAr: { type: "string" },
    status: { type: "string", enum: ["active", "canceled"] },
    startDate: { type: "string", format: "date" },
    endDate: { type: "string", format: "date", description: "startDate + durationDays, inclusive (APP_TIMEZONE)" },
    includesFinancial: { type: "boolean" },
    includesTracking: { type: "boolean" },
  };
  schemas.ParentSubscription = {
    type: "object",
    required: ["id", "parentPlanId", "planName", "planNameAr", "price", "status", "includesFinancial", "includesTracking", "startDate", "endDate"],
    properties: {
      id: { type: "string" },
      ...subscriptionCore,
      price: money("Plan price at payment time (snapshot)"),
    },
    description: "Contract v1.4 §11.5: paymentReference was removed from every subscription object.",
  };
  schemas.AdminParent = {
    type: "object",
    required: ["id", "name", "phone", "alternativePhone", "image", "wallet", "children", "subscription"],
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      phone: { type: "string" }, alternativePhone: { type: "string", nullable: true },
      image: { type: "string", nullable: true },
      wallet: {
        type: "object",
        required: ["amount"],
        properties: {
          amount: money("Total wallet balance across linked children"),
        },
      },
      children: {
        type: "array",
        items: {
          type: "object",
          required: ["id", "name", "studentCode", "walletBalance", "organizationName", "organizationNameAr"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            studentCode: { type: "string" },
            walletBalance: money("Child wallet balance"),
            organizationName: { type: "string", nullable: true },
            organizationNameAr: { type: "string", nullable: true },
          },
        },
      },
      subscription: {
        type: "object",
        nullable: true,
        description: "The active subscription with the latest endDate, or null",
        properties: subscriptionCore,
      },
    },
  };
  schemas.AdminStudent = {
    type: "object",
    required: ["id", "name", "studentCode", "grade", "classroom", "parentNum", "studentImage", "walletBalance", "zoneId", "zoneName", "zoneNameAr", "organizationId", "organizationName", "organizationNameAr", "organization"],
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      studentCode: { type: "string" },
      grade: { type: "string", nullable: true },
      classroom: { type: "string", nullable: true },
      parentNum: { type: "string" },
      studentImage: { type: "string", nullable: true },
      walletBalance: money(),
      zoneId: { type: "string", nullable: true },
      zoneName: { type: "string", nullable: true },
      zoneNameAr: { type: "string", nullable: true },
      organizationId: { type: "string", nullable: true },
      organizationName: { type: "string", nullable: true },
      organizationNameAr: { type: "string", nullable: true },
      organization: {
        type: "object",
        nullable: true,
        required: ["id", "name", "nameAr", "logo", "status"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          nameAr: { type: "string" },
          logo: { type: "string", nullable: true },
          status: { type: "string", enum: ["active", "inActive"] },
        },
      },
    },
  };
  schemas.Payment = {
    type: "object",
    "x-extension": true,
    required: ["id", "paymentReference", "purpose", "parentPlanId", "studentId", "amount", "currency", "status", "claimed", "paymentMethodId", "paymentMethod", "rejectReason", "decidedAt", "createdAt", "paidAt"],
    properties: {
      id: { type: "string" },
      paymentReference: { type: "string", description: "Same as id. Send it to POST /api/parents/wallet/charge (§9.2)." },
      purpose: { type: "string", enum: ["subscription", "wallet"] },
      parentPlanId: { type: "string", nullable: true },
      studentId: { type: "string", nullable: true },
      amount: money(),
      currency: { type: "string", enum: ["EGP"] },
      status: { type: "string", enum: ["pending", "approved", "rejected", "processing", "paid", "failed", "refunded"] },
      claimed: { type: "boolean", description: "True once a subscription or wallet charge used it" },
      paymentMethodId: { type: "string", nullable: true },
      paymentMethod: {
        type: "object",
        nullable: true,
        required: ["id", "name", "type"],
        properties: { id: { type: "string" }, name: { type: "string" }, type: { type: "string", enum: ["manual", "integration"] } },
      },
      rejectReason: { type: "string", nullable: true, description: "Only for a rejected manual payment" },
      decidedAt: { type: "string", format: "date-time", nullable: true, description: "When a super admin approved or rejected it" },
      createdAt: { type: "string", format: "date-time" },
      paidAt: { type: "string", format: "date-time", nullable: true },
    },
  };
  schemas.PaymentCheckout = {
    allOf: [
      ref("Payment"),
      {
        type: "object",
        required: ["checkout"],
        properties: {
          checkout: {
            type: "object",
            required: ["paymentMethodId", "publicKey", "integrationId", "environment", "clientSecret", "checkoutUrl"],
            properties: {
              paymentMethodId: { type: "string" },
              publicKey: { type: "string", description: "Public key of the payment method (for the mobile SDKs)" },
              integrationId: { type: "string" },
              environment: { type: "string", enum: ["test", "live"] },
              clientSecret: { type: "string", description: "Intention client secret; never stored by the server" },
              checkoutUrl: { type: "string", description: "Paymob Unified Checkout URL" },
            },
          },
        },
      },
    ],
  };

  function callbackPath(summary: string): JsonObject {
    return {
      post: {
        tags: ["Payments / Webhooks"],
        summary,
        security: securedNone,
        description:
          "Public, called by the payment gateway only (Paymob Transaction Processed Callback). No bearer token; body limit 64 KB; own rate limit. The payment is found from obj.order.merchant_order_id (= special_reference = payments.id, untrusted) and the `hmac` query parameter is verified (HMAC-SHA512 over Paymob's documented fields, constant-time) with the stored HMAC secret of THAT payment's method. Invalid HMAC, unknown payment or malformed body → 400 and nothing changes. A valid success with the right amount and currency, confirmed with the gateway's inquiry API when the method has an apiKey (skipped without one), makes the payment paid and, for a parent plan, in the same transaction starts the subscription (that day + durationDays) or, when the parent already has an active subscription, extends it (endDate + the paid plan's durationDays; it keeps its own plan and flags). No parent notification for gateway results. A valid failure → failed. Duplicates are no-ops (200). 503 when the inquiry cannot be reached (the gateway retries).",
        parameters: [queryParam("hmac", { type: "string" }, "HMAC-SHA512 hex computed by the gateway", true)],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["type", "obj"],
            properties: { type: { type: "string", example: "TRANSACTION" }, obj: { type: "object", additionalProperties: true } },
          },
          { type: "TRANSACTION", obj: { id: 192036465, success: true, pending: false, amount_cents: 10000, currency: "EGP", order: { id: 217503754, merchant_order_id: paymentExample.id } } }
        ),
        responses: {
          ...okResponse(envelope({ type: "object", properties: { outcome: { type: "string" } } }, { outcome: "paid, subscription started" })),
          ...errorResponses([400, 413, 503]),
        },
      },
    };
  }

  Object.assign(paths, {
    ...buildCrudPaths({
      basePath: "/api/superadmin/parent-plans",
      tag: "Super Admin / Parent Plans",
      resourceName: "parent plan",
      schemaRef: "ParentPlan",
      example: parentPlanExample,
      createBodySchema: { type: "object", required: planRequired, properties: planProps },
      createExample: (({ id: _id, ...rest }) => rest)(parentPlanExample),
      updateBodySchema: { type: "object", properties: planProps },
      updateExample: { price: 120, status: "inActive" },
      extraListParams: [queryParam("status", { type: "string", enum: ["active", "inActive"] }, "Filter by status")],
    }),
    "/api/superadmin/parents": {
      get: {
        tags: ["Super Admin / Parents"],
        summary: "List parents with their wallet amount, children and active subscription (read-only)",
        parameters: [
          ...paginationQueryParams.filter((p) => p.name !== "search"),
          queryParam("search", { type: "string" }, "Name or phone"),
          queryParam("hasActivePlan", { type: "string", enum: ["true", "false"] }, "Only parents with / without an active subscription"),
        ],
        responses: {
          ...okResponse(paginated("AdminParent", adminParentExample)),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    "/api/superadmin/students": {
      get: {
        tags: ["Super Admin / Students"],
        summary: "List all students across organizations (read-only)",
        parameters: [
          ...paginationQueryParams.filter((p) => p.name !== "search"),
          queryParam("search", { type: "string" }, "Student name, studentCode, or parentNum"),
          queryParam("organizationId", { type: "string" }, "Filter by current organization ID"),
        ],
        responses: {
          ...okResponse(paginated("AdminStudent", adminStudentExample)),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    "/api/parents/parent-plans": {
      get: {
        tags: ["Parent App / Plans"],
        summary: "Active parent plans (no pro check)",
        responses: {
          ...okResponse(envelope({ type: "array", items: ref("ParentPlanPublic") }, [parentPlanPublicExample])),
          ...errorResponses([401, 403]),
        },
      },
    },
    "/api/parents/subscribe": {
      post: {
        tags: ["Parent App / Subscriptions"],
        summary: "Pay for a parent plan (contract v1.4 §11.5)",
        description:
          "The amount is the plan price from the database (plan snapshotted on the payment). Manual method: receipt (image) required, payment pending until the super admin approves; no subscription yet. Integration method: no receipt, payment processing, the gateway is started with that method's credentials and the response gains an additive checkout object; the subscription starts when the verified callback arrives. 400 paymentMethodId missing/unknown/inactive; 400 receipt missing for manual or sent for integration; 404 plan missing or inactive; 409 already an active subscription; 502 gateway unavailable.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["parentPlanId", "paymentMethodId"],
            additionalProperties: false,
            properties: {
              parentPlanId: { type: "string" },
              paymentMethodId: { type: "string" },
              receipt: { allOf: [ref("FileUpload")], nullable: true, description: "Required for a manual method, null/omitted for an integration. Images only (image/jpeg, image/jpg, image/png, max 5 MB per §0.6); a PDF → 400" },
            },
          },
          { parentPlanId: "pp1", paymentMethodId: "pm-manual", receipt: { fileName: "receipt.png", mimeType: "image/png", base64: "iVBORw0KGgo..." } }
        ),
        responses: {
          ...createdResponse(
            envelope(ref("SubscribePaymentResponse"), {
              paymentId: "6f1c2b9e-1d3a-4c55-9a51-0d6f4b7f0a11",
              status: "pending",
              amount: 100,
              paymentMethod: { id: "pm-manual", name: "Bank transfer", type: "manual" },
              receipt: "https://api.kidsero.com/uploads/receipts/r.png",
              subscription: null,
            })
          ),
          ...errorResponses([400, 401, 403, 404, 409, 502, 503]),
        },
      },
    },
    "/api/parents/subscription": {
      get: {
        tags: ["Parent App / Plans"],
        summary: "The active subscription, or data: null",
        responses: {
          ...okResponse(envelope({ ...ref("ParentSubscription"), nullable: true } as JsonObject, subscriptionExample)),
          ...errorResponses([401, 403]),
        },
      },
    },
    "/api/parents/payments": {
      post: {
        tags: ["Parent App / Payments"],
        summary: "Start a wallet charge through the gateway (Not in the contract)",
        "x-extension": true,
        description:
          "Extension. Since v1.4 wallet charges only (purpose subscription → 400: use POST /subscribe). Order: Pro plan 403, linked student 404, no gateway 409 \"No payment gateway is configured\" (the default active integration method, else the only active one). Creates a processing payment and a gateway intention with that method's credentials. Only a verified callback makes it paid; then POST /wallet/charge claims it by paymentReference.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["purpose", "studentId", "amount"],
            additionalProperties: false,
            properties: {
              purpose: { type: "string", enum: ["wallet"] },
              studentId: { type: "string" },
              amount: { ...money("Greater than 0, at most 2 decimals"), exclusiveMinimum: true, minimum: 0 },
            },
          },
          { purpose: "wallet", studentId: "s1", amount: 100 }
        ),
        responses: {
          ...createdResponse(
            envelope(ref("PaymentCheckout"), {
              ...paymentExample,
              checkout: {
                paymentMethodId: "pm-card",
                publicKey: "egy_pk_test_xxx",
                integrationId: "5966344",
                environment: "test",
                clientSecret: "egy_csk_test_xxx",
                checkoutUrl: "https://eg.checkout.paymob.com/?publicKey=egy_pk_test_xxx&clientSecret=egy_csk_test_xxx",
              },
            })
          ),
          ...errorResponses([400, 401, 403, 404, 409, 502, 503]),
        },
      },
    },
    "/api/parents/payments/{id}": {
      get: {
        tags: ["Parent App / Payments"],
        summary: "Status of the parent's own payment: wallet charge or plan payment (Not in the contract)",
        "x-extension": true,
        description:
          "Extension. The caller's own payment only (another parent's or unknown id → 404). Works for plan payments (POST /subscribe) too: the app reads rejectReason here after a paymentRejected notification.",
        parameters: [pathParam("id", "Payment id (paymentId of /subscribe, or paymentReference of a wallet charge)")],
        responses: {
          ...okResponse(
            envelope(ref("Payment"), {
              ...paymentExample,
              purpose: "subscription",
              parentPlanId: "pp1",
              studentId: null,
              status: "rejected",
              paymentMethodId: "pm-manual",
              paymentMethod: { id: "pm-manual", name: "Bank transfer", type: "manual" },
              rejectReason: "Receipt is unreadable",
              decidedAt: "2026-12-09T10:00:00Z",
            })
          ),
          ...errorResponses([401, 403, 404]),
        },
      },
    },
    "/api/payments/callback": callbackPath("Gateway callback (contract v1.4 §11.5)"),
    "/api/payments/paymob/processed": callbackPath("Older alias of /api/payments/callback (same handler)"),
  });
}

// ── Contract v1.4: payment methods (§11), parent plan payments (§11.5) ─────
{
  const schemas = components.schemas as JsonObject;
  const gatewayProps: JsonObject = {
    environment: { type: "string", enum: ["test", "live"] },
    isDefault: { type: "boolean", description: "Only one method is the default; saving true clears the others" },
    secretKey: { type: "string", writeOnly: true, description: "Stored encrypted (AES-256-GCM); never returned" },
    publicKey: { type: "string" },
    integrationId: { type: "string" },
    hmac: { type: "string", writeOnly: true, description: "Stored encrypted (AES-256-GCM); never returned" },
    callbackUrl: { type: "string", format: "uri", description: "Absolute http(s) URL, normally https://<api-host>/api/payments/callback" },
    apiKey: {
      type: "string",
      writeOnly: true,
      "x-extension": true,
      description:
        "Extension (not in the contract), optional: the Paymob account API key for the transaction inquiry. Stored encrypted (AES-256-GCM); never returned (see hasApiKey). Omitted or \"\" on PUT keeps it. Without one the inquiry is skipped (HMAC, amount, currency and the unique transaction id are still enforced).",
    },
    redirectionUrl: {
      type: "string",
      format: "uri",
      nullable: true,
      "x-extension": true,
      description: "Extension (not in the contract), optional: where the gateway sends the parent after paying. Absolute URL; https in production. null on PUT clears it.",
    },
  };
  const baseProps: JsonObject = {
    name: { type: "string", minLength: 1 },
    nameAr: { type: "string", minLength: 1 },
    logo: { allOf: [ref("FileUpload")], nullable: true },
    isActive: { type: "boolean" },
  };
  schemas.PaymentMethod = {
    type: "object",
    required: ["id", "name", "nameAr", "logo", "type", "isActive", "isDefault", "environment", "publicKey", "integrationId", "callbackUrl", "hasSecretKey", "hasHmac", "hasApiKey", "redirectionUrl", "createdAt", "updatedAt"],
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      nameAr: { type: "string" },
      logo: { type: "string", nullable: true, description: "Image URL" },
      type: { type: "string", enum: ["manual", "integration"] },
      isActive: { type: "boolean" },
      isDefault: { type: "boolean", description: "Always false for a manual method" },
      environment: { type: "string", enum: ["test", "live"], nullable: true },
      publicKey: { type: "string", nullable: true },
      integrationId: { type: "string", nullable: true },
      callbackUrl: { type: "string", nullable: true },
      hasSecretKey: { type: "boolean", description: "The secret key itself is never returned" },
      hasHmac: { type: "boolean", description: "The HMAC secret itself is never returned" },
      hasApiKey: { type: "boolean", "x-extension": true, description: "Extension: an inquiry API key is stored (the key itself is never returned)" },
      redirectionUrl: { type: "string", nullable: true, "x-extension": true, description: "Extension: where the gateway sends the parent after paying" },
      createdAt: { type: "string", format: "date-time" },
      updatedAt: { type: "string", format: "date-time" },
    },
  };
  schemas.ParentPaymentMethod = {
    type: "object",
    required: ["id", "name", "nameAr", "logo", "type"],
    description: "Manual: id, name, nameAr, logo, type. Integration adds publicKey, integrationId, environment, isDefault. Never secrets or the callback URL.",
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      nameAr: { type: "string" },
      logo: { type: "string", nullable: true },
      type: { type: "string", enum: ["manual", "integration"] },
      publicKey: { type: "string" },
      integrationId: { type: "string" },
      environment: { type: "string", enum: ["test", "live"] },
      isDefault: { type: "boolean" },
    },
  };
  schemas.SubscribePaymentResponse = {
    type: "object",
    required: ["paymentId", "status", "amount", "paymentMethod", "receipt", "subscription"],
    properties: {
      paymentId: { type: "string" },
      status: { type: "string", enum: ["pending", "processing"] },
      amount: { type: "number", multipleOf: 0.01 },
      paymentMethod: {
        type: "object",
        required: ["id", "name", "type"],
        properties: { id: { type: "string" }, name: { type: "string" }, type: { type: "string", enum: ["manual", "integration"] } },
      },
      receipt: { type: "string", nullable: true, description: "Image URL (manual only)" },
      subscription: { type: "object", nullable: true, description: "Always null: the plan starts on approval or on the verified callback" },
      checkout: {
        type: "object",
        description: "Additive, integration only: what the app needs to open the gateway checkout",
        properties: {
          paymentMethodId: { type: "string" },
          publicKey: { type: "string" },
          integrationId: { type: "string" },
          environment: { type: "string", enum: ["test", "live"] },
          clientSecret: { type: "string" },
          checkoutUrl: { type: "string" },
        },
      },
    },
  };
  schemas.ParentPayment = {
    type: "object",
    required: ["id", "purpose", "parent", "parentPlan", "student", "paymentMethod", "amount", "status", "receipt", "rejectReason", "createdAt", "decidedAt"],
    properties: {
      id: { type: "string" },
      purpose: { type: "string", enum: ["subscription", "wallet"] },
      parent: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, phone: { type: "string" } } },
      parentPlan: {
        type: "object",
        nullable: true,
        properties: { id: { type: "string", nullable: true }, name: { type: "string" }, nameAr: { type: "string" }, price: { type: "number" } },
      },
      student: {
        type: "object",
        nullable: true,
        properties: { id: { type: "string" }, name: { type: "string" }, studentCode: { type: "string" } },
      },
      paymentMethod: {
        type: "object",
        nullable: true,
        properties: { id: { type: "string" }, name: { type: "string" }, nameAr: { type: "string" }, type: { type: "string", enum: ["manual", "integration"] } },
      },
      amount: { type: "number", multipleOf: 0.01 },
      status: { type: "string", enum: ["pending", "approved", "rejected", "processing", "paid", "failed", "refunded"] },
      receipt: { type: "string", nullable: true, description: "Image URL; null for integration payments" },
      rejectReason: { type: "string", nullable: true },
      createdAt: { type: "string", format: "date-time" },
      decidedAt: { type: "string", format: "date-time", nullable: true },
    },
  };

  const methodExample = {
    id: "pm-card",
    name: "Card gateway",
    nameAr: "بوابة البطاقات",
    logo: null,
    type: "integration",
    isActive: true,
    isDefault: true,
    environment: "test",
    publicKey: "egy_pk_test_xxx",
    integrationId: "5966344",
    callbackUrl: "https://api.kidsero.com/api/payments/callback",
    hasSecretKey: true,
    hasHmac: true,
    hasApiKey: true,
    redirectionUrl: "https://app.kidsero.com/payment-done",
    createdAt: "2026-12-09T09:00:00Z",
    updatedAt: "2026-12-09T09:00:00Z",
  };
  const parentPaymentExample = {
    id: "6f1c2b9e-1d3a-4c55-9a51-0d6f4b7f0a11",
    purpose: "subscription",
    parent: { id: "pr1", name: "Hassan", phone: "+201222222222" },
    parentPlan: { id: "pp1", name: "Pro", nameAr: "برو", price: 100 },
    student: null,
    paymentMethod: { id: "pm-manual", name: "Bank transfer", nameAr: "تحويل بنكي", type: "manual" },
    amount: 100,
    status: "pending",
    receipt: "https://api.kidsero.com/uploads/receipts/r.png",
    rejectReason: null,
    createdAt: "2026-12-09T09:00:00Z",
    decidedAt: null,
  };

  Object.assign(paths, {
    ...buildCrudPaths({
      basePath: "/api/superadmin/payment-methods",
      tag: "Super Admin / Payment Methods",
      resourceName: "payment method",
      schemaRef: "PaymentMethod",
      example: methodExample,
      extraListParams: [
        queryParam("type", { type: "string", enum: ["manual", "integration"] }, "Filter by type"),
        queryParam("isActive", { type: "string", enum: ["true", "false"] }, "Filter by active flag"),
      ],
      createBodySchema: {
        oneOf: [
          {
            type: "object",
            title: "manual",
            required: ["name", "nameAr", "type", "isActive"],
            additionalProperties: false,
            description: "Any gateway key (secretKey, publicKey, integrationId, hmac, callbackUrl, environment, isDefault, apiKey, redirectionUrl) → 400 on that field",
            properties: { ...baseProps, type: { type: "string", enum: ["manual"] } },
          },
          {
            type: "object",
            title: "integration",
            required: ["name", "nameAr", "type", "isActive", "environment", "isDefault", "secretKey", "publicKey", "integrationId", "hmac", "callbackUrl"],
            description: "apiKey and redirectionUrl are optional extensions.",
            additionalProperties: false,
            properties: { ...baseProps, type: { type: "string", enum: ["integration"] }, ...gatewayProps },
          },
        ],
      },
      createExample: {
        name: "Card gateway",
        nameAr: "بوابة البطاقات",
        type: "integration",
        isActive: true,
        isDefault: true,
        environment: "test",
        logo: null,
        secretKey: "egy_sk_test_xxx",
        publicKey: "egy_pk_test_xxx",
        integrationId: "5966344",
        hmac: "XXXXXXXX",
        callbackUrl: "https://api.kidsero.com/api/payments/callback",
        apiKey: "ZXlKaGJHY2lPaUpJVXpVeE1pSXNJblI1Y0NJNklrcFhWQ0o5...",
        redirectionUrl: "https://app.kidsero.com/payment-done",
      },
      updateBodySchema: {
        type: "object",
        additionalProperties: false,
        description: "Partial. type cannot change (400). secretKey/hmac omitted or \"\" keep the stored value. Gateway keys on a manual method → 400. DELETE → 409 while a pending or processing payment uses the method.",
        properties: { ...baseProps, type: { type: "string", enum: ["manual", "integration"] }, ...gatewayProps },
      },
      updateExample: { isDefault: true, secretKey: "" },
    }),
    "/api/superadmin/parent-payments": {
      get: {
        tags: ["Super Admin / Parent Payments"],
        summary: "Parent plan & wallet payments (contract v1.4 §11.5)",
        description: "Lists subscription and wallet payments. Permission parent_payments view.",
        parameters: [
          ...paginationQueryParams,
          queryParam("status", { type: "string", enum: ["pending", "approved", "rejected", "processing", "paid", "failed", "refunded"] }, "Filter by status"),
          queryParam("type", { type: "string", enum: ["manual", "integration"] }, "Filter by payment method type"),
          queryParam("purpose", { type: "string", enum: ["subscription", "wallet"] }, "Filter by payment purpose"),
        ],
        responses: {
          ...okResponse(paginated("ParentPayment", parentPaymentExample)),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    "/api/superadmin/parent-payments/{id}/approve": {
      post: {
        tags: ["Super Admin / Parent Payments"],
        summary: "Approve a manual payment: the subscription starts today",
        description: "Pending manual payments only, else 409. Also creates a paymentApproved parent notification and push (extension, same transaction). One transaction: approved + subscription (startDate = today in APP_TIMEZONE, endDate = startDate + durationDays, plan snapshot from the payment). 409 when the parent already has an active subscription (the payment stays pending). Permission parent_payments update.",
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope(ref("ParentPayment"), { ...parentPaymentExample, status: "approved", decidedAt: "2026-12-09T10:00:00Z" })),
          ...errorResponses([401, 403, 404, 409]),
        },
      },
    },
    "/api/superadmin/parent-payments/{id}/reject": {
      post: {
        tags: ["Super Admin / Parent Payments"],
        summary: "Reject a manual payment",
        description: "Pending manual payments only, else 409. No subscription. Also creates a paymentRejected parent notification and push (extension, same transaction). Permission parent_payments update.",
        parameters: [pathParam("id")],
        requestBody: jsonBody(
          { type: "object", required: ["reason"], additionalProperties: false, properties: { reason: { type: "string", minLength: 1, maxLength: 1000 } } },
          { reason: "Receipt is unreadable" }
        ),
        responses: {
          ...okResponse(envelope(ref("ParentPayment"), { ...parentPaymentExample, status: "rejected", rejectReason: "Receipt is unreadable", decidedAt: "2026-12-09T10:00:00Z" })),
          ...errorResponses([400, 401, 403, 404, 409]),
        },
      },
    },
    "/api/parents/payment-methods": {
      get: {
        tags: ["Parent App / Subscriptions"],
        summary: "Active payment methods (contract v1.4 §11.5)",
        description: "Active methods only, the default first. Never secrets or the callback URL.",
        responses: {
          ...okResponse(
            envelope({ type: "array", items: ref("ParentPaymentMethod") }, [
              { id: "pm-card", name: "Card gateway", nameAr: "بوابة البطاقات", logo: null, type: "integration", publicKey: "egy_pk_test_xxx", integrationId: "5966344", environment: "test", isDefault: true },
              { id: "pm-manual", name: "Bank transfer", nameAr: "تحويل بنكي", logo: null, type: "manual" },
            ])
          ),
          ...errorResponses([401, 403]),
        },
      },
    },
  });
}

// ── Contract v1.3 Phase 2: attendance, transfers, notification types ───────
{
  const schemas = components.schemas as JsonObject;
  const attendanceStatuses = ["boarded", "absent", "toBeDropped", "arrivedHome", "notRiding"];
  const studentRef = { type: "object", required: ["id", "name"], properties: { id: { type: "string" }, name: { type: "string" } } };
  const orgRef = {
    type: "object",
    required: ["id", "name", "nameAr"],
    properties: { id: { type: "string" }, name: { type: "string" }, nameAr: { type: "string", nullable: true } },
  };

  // §9.8: new alert types, referenceId, nullable trip fields.
  const notif = schemas.ParentNotification as { required: string[]; properties: Record<string, JsonObject> };
  notif.properties.alertType = {
    type: "string",
    enum: ["driverComing", "arrived", "stopUpdated", "absent", "arrivedHome", "transferRequest"],
  };
  notif.properties.tripId = { type: "string", nullable: true, description: "trip_run id (same as GET /home); null for a transfer" };
  notif.properties.rideName = { type: "string", nullable: true };
  notif.properties.pickupPointId = { type: "string", nullable: true, description: "null for a transfer (and for absent/arrivedHome of a child without a stop)" };
  notif.properties.pickupPointName = { type: "string", nullable: true };
  notif.properties.order = { type: "integer", nullable: true, description: "null when pickupPointId is null" };
  notif.properties.referenceId = { type: "string", nullable: true, description: "Transfer request id for transferRequest, else null" };
  notif.required.splice(notif.required.indexOf("createdAt"), 0, "referenceId");
  (examples.parentNotification as Record<string, unknown>).referenceId = null;

  // Extension (v1.4 decisions): manual payment decisions notify the parent.
  notif.properties.alertType = {
    type: "string",
    enum: ["driverComing", "arrived", "stopUpdated", "absent", "arrivedHome", "transferRequest", "paymentApproved", "paymentRejected", "schoolBusRequest", "braceletUsedByOther"],
    description:
      "braceletUsedByOther (contract §8.5): the cashier refused the bracelet because the person was not the child; tripId, pickupPointId and referenceId are null. paymentApproved / paymentRejected are an extension (x-extension, docs/CONTRACT_EXTENSIONS.md): studentId, studentName, tripId and pickupPointId are null and referenceId is the payment id (read the reject reason from GET /api/parents/payments/{referenceId}).",
  };
  notif.properties.studentId = { type: "string", nullable: true, description: "null for paymentApproved / paymentRejected (extension)" };
  notif.properties.studentName = { type: "string", nullable: true, description: "null for paymentApproved / paymentRejected (extension)" };
  notif.properties.referenceId = {
    type: "string",
    nullable: true,
    description: "Request id for transferRequest and schoolBusRequest, payment id for paymentApproved / paymentRejected (extension), else null",
  };
  (notif as Record<string, unknown>)["x-extension-values"] = ["paymentApproved", "paymentRejected"];

  // §9.6: GET /home gains attendanceStatus per trip.
  const homeTrip = schemas.ParentHomeTrip as { required: string[]; properties: Record<string, JsonObject> };
  homeTrip.properties = Object.fromEntries(
    Object.entries(homeTrip.properties).flatMap(([k, v]) =>
      k === "status"
        ? [[k, v], ["attendanceStatus", { type: "string", enum: attendanceStatuses, nullable: true, description: "null until the driver marks this child" }]]
        : [[k, v]]
    )
  );
  homeTrip.required.splice(homeTrip.required.indexOf("status") + 1, 0, "attendanceStatus");

  schemas.ParentAttendance = {
    type: "object",
    required: ["tripId", "rideName", "rideNameAr", "rideType", "date", "status", "pickupPointId", "pickupPointName", "pickupPointNameAr", "markedAt"],
    properties: {
      tripId: { type: "string", description: "trip_run id" },
      rideName: { type: "string" },
      rideNameAr: { type: "string", nullable: true },
      rideType: { type: "string", enum: ["morning", "afternoon"] },
      date: { type: "string", format: "date" },
      status: { type: "string", enum: attendanceStatuses },
      pickupPointId: { type: "string", nullable: true },
      pickupPointName: { type: "string", nullable: true },
      pickupPointNameAr: { type: "string", nullable: true },
      markedAt: { type: "string", format: "date-time" },
    },
  };
  schemas.StudentTransfer = {
    type: "object",
    required: ["id", "status", "student", "fromOrganization", "toOrganization", "grade", "classroom", "zoneId", "createdAt", "decidedAt"],
    properties: {
      id: { type: "string" },
      status: { type: "string", enum: ["pending", "accepted", "rejected", "canceled"] },
      student: {
        type: "object",
        required: ["id", "name", "studentCode"],
        properties: { id: { type: "string" }, name: { type: "string" }, studentCode: { type: "string" } },
      },
      fromOrganization: { ...orgRef, nullable: true },
      toOrganization: orgRef,
      grade: { type: "string" },
      classroom: { type: "string" },
      zoneId: { type: "string", nullable: true },
      createdAt: { type: "string", format: "date-time" },
      decidedAt: { type: "string", format: "date-time", nullable: true },
    },
  };
  const transferExample = {
    id: "tr1",
    status: "pending",
    student: { id: "s1", name: "Ahmed", studentCode: "STU-0001" },
    fromOrganization: { id: "o1", name: "Future School", nameAr: "مدرسة المستقبل" },
    toOrganization: { id: "o2", name: "Nile School", nameAr: "مدرسة النيل" },
    grade: "5",
    classroom: "A",
    zoneId: "z9",
    createdAt: "2026-12-07T12:00:00Z",
    decidedAt: null,
  };

  // §7.2: afternoon start list; strict driver schemas.
  const start = (paths["/api/drivers/trip/start"] as Record<string, JsonObject>).post!;
  start.description =
    "Morning trip: body { tripId } only (studentIds → 400). Afternoon trip: studentIds is required (400 if missing) and must be a subset of the trip's students (400 otherwise): listed students become toBeDropped, the others notRiding (absent notification to their parents). Extra keys → 400.";
  start.requestBody = jsonBody(
    {
      type: "object",
      required: ["tripId"],
      additionalProperties: false,
      properties: {
        tripId: { type: "string", description: "trip_run.id" },
        studentIds: { type: "array", items: { type: "string" }, uniqueItems: true, description: "Afternoon trips only: the students taken home" },
      },
    },
    { tripId: "run-1", studentIds: ["s1", "s3"] }
  );
  for (const p of ["/api/drivers/trip/end", "/api/drivers/trip/pickup-point/arrive", "/api/drivers/trip/pickup-point/complete"]) {
    const op = (paths[p] as Record<string, JsonObject>).post!;
    ((op.requestBody as JsonObject).content as Record<string, { schema: JsonObject }>)["application/json"]!.schema.additionalProperties = false;
  }
  (paths["/api/drivers/trip/pickup-point/complete"] as Record<string, JsonObject>).post!.description =
    "Morning trip: 409 \"Boarding list is required\" until POST /trip/pickup-point/boarding succeeded for this stop.";

  // §6.3: add-existing.
  const addExisting = (paths["/api/organization/students/add-existing"] as Record<string, JsonObject>).post!;
  addExisting.description =
    "Student in no organization → added immediately (201, data = the student). Student in another organization → the student does not move: a transfer request is created and every linked parent is notified (201, message \"Transfer request sent to the parent\", data = the transfer request). 409: already in this organization, no linked parent (\"No parent is linked to this student\"), or a pending request exists. Permission: students create.";
  addExisting.responses = {
    "201": {
      description: "Added immediately (data = Student) or transfer request created (data = StudentTransfer)",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["message", "data"],
            properties: { message: { type: "string" }, data: { oneOf: [ref("Student"), ref("StudentTransfer")] } },
          },
          examples: {
            added: { value: { message: "success", data: examples.student } },
            transfer: { value: { message: "Transfer request sent to the parent", data: transferExample } },
          },
        },
      },
    },
    ...errorResponses([400, 401, 403, 404, 409]),
  };

  Object.assign(paths, {
    "/api/drivers/trip/pickup-point/boarding": {
      post: {
        tags: ["Driver App / Trips"],
        summary: "Save the boarding list of the current arrived stop (morning trips)",
        description:
          "Contract v1.3 §7.1. Called after arrive and before complete. studentIds = the students of THIS stop who got on (may be empty); the others assigned to this stop become absent (notification absent to their parents). Sending it again before complete replaces the list. 400: an id not assigned to this stop on this trip. 409: afternoon trip, not the current arrived stop, or trip not inProgress.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["tripId", "pickupPointId", "studentIds"],
            additionalProperties: false,
            properties: {
              tripId: { type: "string", description: "trip_run.id" },
              pickupPointId: { type: "string" },
              studentIds: { type: "array", items: { type: "string" }, uniqueItems: true },
            },
          },
          { tripId: "t1", pickupPointId: "p1", studentIds: ["s1"] }
        ),
        responses: {
          ...okResponse(
            envelope(
              {
                type: "object",
                required: ["tripId", "pickupPointId", "boarded", "absent"],
                properties: {
                  tripId: { type: "string" },
                  pickupPointId: { type: "string" },
                  boarded: { type: "array", items: studentRef },
                  absent: { type: "array", items: studentRef },
                },
              },
              { tripId: "t1", pickupPointId: "p1", boarded: [{ id: "s1", name: "Ahmed" }], absent: [{ id: "s2", name: "Mona" }] }
            )
          ),
          ...errorResponses([400, 401, 403, 404, 409]),
        },
      },
    },
    "/api/drivers/trip/students/arrived-home": {
      post: {
        tags: ["Driver App / Trips"],
        summary: "Mark students as arrived home (afternoon trips)",
        description:
          "Contract v1.3 §7.2. Every id must currently be toBeDropped; they become arrivedHome (notification arrivedHome to their parents). Can be called more than once. 409: morning trip, a student not toBeDropped, or trip not inProgress. Ending the trip does not require it.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["tripId", "studentIds"],
            additionalProperties: false,
            properties: {
              tripId: { type: "string", description: "trip_run.id" },
              studentIds: { type: "array", items: { type: "string" }, minItems: 1, uniqueItems: true },
            },
          },
          { tripId: "t1", studentIds: ["s1"] }
        ),
        responses: {
          ...okResponse(
            envelope(
              {
                type: "object",
                required: ["tripId", "arrivedHome"],
                properties: {
                  tripId: { type: "string" },
                  arrivedHome: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["id", "name", "markedAt"],
                      properties: { id: { type: "string" }, name: { type: "string" }, markedAt: { type: "string", format: "date-time" } },
                    },
                  },
                },
              },
              { tripId: "t1", arrivedHome: [{ id: "s1", name: "Ahmed", markedAt: "2026-12-07T14:10:00Z" }] }
            )
          ),
          ...errorResponses([400, 401, 403, 404, 409]),
        },
      },
    },
    "/api/organization/student-transfers": {
      get: {
        tags: ["Organization / Students"],
        summary: "Transfer requests TO this organization",
        description: "Contract v1.3 §6.3. Permission: student_transfers view.",
        parameters: [
          queryParam("page", { type: "integer", minimum: 1 }, "Page number"),
          queryParam("limit", { type: "integer", minimum: 1, maximum: 100 }, "Page size"),
          queryParam("status", { type: "string", enum: ["pending", "accepted", "rejected", "canceled"] }, "Filter by status"),
        ],
        responses: {
          ...okResponse(paginated("StudentTransfer", transferExample)),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    "/api/organization/student-transfers/{id}": {
      delete: {
        tags: ["Organization / Students"],
        summary: "Cancel a pending transfer request created by this organization",
        description: "Contract v1.3 §6.3. 404 if not a request of this organization; 409 if it is no longer pending. Permission: student_transfers delete.",
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope({ type: "object" }, {})),
          ...errorResponses([401, 403, 404, 409]),
        },
      },
    },
    "/api/parents/attendance": {
      get: {
        tags: ["Parent App / Attendance"],
        summary: "Attendance of a linked child on a date (one row per trip)",
        description: "Contract v1.3 §9.6. No Pro check. 404 if the child is not linked. Empty array when nothing is marked.",
        parameters: [
          queryParam("studentId", { type: "string" }, "Linked child", true),
          queryParam("date", { type: "string", format: "date" }, "YYYY-MM-DD", true),
        ],
        responses: {
          ...okResponse(
            envelope({ type: "array", items: ref("ParentAttendance") }, [
              {
                tripId: "t1",
                rideName: "Morning Route 1",
                rideNameAr: "رحلة الصباح 1",
                rideType: "morning",
                date: "2026-12-07",
                status: "absent",
                pickupPointId: "p1",
                pickupPointName: "Gate 3",
                pickupPointNameAr: "البوابة 3",
                markedAt: "2026-12-07T05:20:00Z",
              },
            ])
          ),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
    },
    "/api/parents/transfer-requests": {
      get: {
        tags: ["Parent App / Transfers"],
        summary: "Pending transfer requests for linked children",
        description: "Contract v1.3 §9.7. No Pro check.",
        responses: {
          ...okResponse(envelope({ type: "array", items: ref("StudentTransfer") }, [transferExample])),
          ...errorResponses([401, 403]),
        },
      },
    },
    "/api/parents/transfer-requests/{id}/accept": {
      post: {
        tags: ["Parent App / Transfers"],
        summary: "Accept a transfer request (the student moves)",
        description:
          "Contract v1.3 §9.7. No body. Only a linked parent; the first decision stands (the other parent gets 409). 404 if not for one of this parent's children. 409: not pending, the student is on an inProgress trip of the current organization, or the requesting organization is inactive / the zone no longer exists (the request becomes canceled).",
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope(ref("StudentTransfer"), { ...transferExample, status: "accepted", decidedAt: "2026-12-07T13:00:00Z" })),
          ...errorResponses([401, 403, 404, 409]),
        },
      },
    },
    "/api/parents/transfer-requests/{id}/reject": {
      post: {
        tags: ["Parent App / Transfers"],
        summary: "Reject a transfer request (the student stays)",
        description: "Contract v1.3 §9.7. No body. Same rules as accept.",
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope(ref("StudentTransfer"), { ...transferExample, status: "rejected", decidedAt: "2026-12-07T13:00:00Z" })),
          ...errorResponses([401, 403, 404, 409]),
        },
      },
    },
  });
}

// ── Contract v1.3 Phase 3: financial departments, bracelet, wallets, payouts, financial app ──
{
  const schemas = components.schemas as Record<string, JsonObject>;
  const money = (description?: string): JsonObject => ({
    type: "number",
    multipleOf: 0.01,
    ...(description ? { description } : {}),
  });
  const positiveMoney = (description: string): JsonObject => ({ ...money(description), minimum: 0, exclusiveMinimum: true });
  const idemHeader = (required: boolean): JsonObject => ({
    name: "Idempotency-Key",
    in: "header",
    required,
    description:
      "8–128 of [A-Za-z0-9_.:-]. Same key + same body → the stored response with header Idempotent-Replay: true; another body → 422; still running → 409. Keys expire after 24 h.",
    schema: { type: "string", minLength: 8, maxLength: 128, pattern: "^[A-Za-z0-9_.:-]+$" },
  });
  const dateQuery = (name: string, required: boolean) =>
    queryParam(name, { type: "string", format: "date" }, "YYYY-MM-DD (APP_TIMEZONE day)", required);
  const pageParams = paginationQueryParams.filter((p) => p.name !== "search");
  const securedFinancial = [{ financialAuth: [] }];
  const fileOrNull: JsonObject = { allOf: [ref("FileUpload")], nullable: true };
  const payoutStatus = queryParam("status", { type: "string", enum: ["pending", "approved", "rejected"] }, "Filter by status");

  (components.securitySchemes as JsonObject).financialAuth = {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description: "JWT Bearer token returned from /api/financial/login (panel financial, sub = department id)",
  };

  // Student gains a read-only wallet balance. v1.5 §14A.1: no bracelet field;
  // the bracelet is programmed with the server-generated studentCode.
  const student = schemas.Student as { required: string[]; properties: JsonObject };
  student.properties.walletBalance = { ...money("Read-only; changed only by wallet charges and bracelet payments"), readOnly: true };
  student.required.push("walletBalance");
  if (student.properties.studentCode && typeof student.properties.studentCode === "object") {
    (student.properties.studentCode as JsonObject).description =
      "Server-generated on the first create, unique, read-only. v1.5: also the value programmed on the payment bracelet (plain NDEF text).";
  }

  const namePair = { id: { type: "string" }, name: { type: "string" }, nameAr: { type: "string" } };
  const walletProps = { availableBalance: money(), pendingPayout: money() };
  schemas.DepartmentWallet = { type: "object", required: Object.keys(walletProps), properties: walletProps };
  schemas.FinancialDepartment = {
    type: "object",
    required: ["id", "name", "nameAr", "phone", "isOutsource", "logo", "wallet", "createdAt"],
    properties: {
      ...namePair,
      phone: { type: "string" },
      isOutsource: { type: "boolean" },
      logo: { type: "string", format: "uri", nullable: true },
      wallet: ref("DepartmentWallet"),
      createdAt: { type: "string", format: "date-time" },
    },
  };
  schemas.FinancialUser = {
    type: "object",
    required: ["id", "name", "nameAr", "phone", "logo", "isOutsource", "organization"],
    properties: {
      ...namePair,
      phone: { type: "string" },
      logo: { type: "string", format: "uri", nullable: true },
      isOutsource: { type: "boolean" },
      organization: ref("OrganizationBrand"),
    },
  };
  schemas.Payout = {
    type: "object",
    required: ["id", "amount", "status", "requestedBy", "note", "financialDepartment", "organization", "createdAt", "decidedAt", "rejectReason"],
    properties: {
      id: { type: "string" },
      amount: money(),
      status: { type: "string", enum: ["pending", "approved", "rejected"] },
      requestedBy: { type: "string", enum: ["organization", "department"] },
      note: { type: "string", nullable: true },
      financialDepartment: {
        type: "object",
        required: ["id", "name", "nameAr", "isOutsource"],
        properties: { ...namePair, isOutsource: { type: "boolean" } },
      },
      organization: { type: "object", required: ["id", "name", "nameAr"], properties: namePair },
      createdAt: { type: "string", format: "date-time" },
      decidedAt: { type: "string", format: "date-time", nullable: true },
      rejectReason: { type: "string", nullable: true },
    },
  };
  schemas.ProductCategory = { type: "object", required: ["id", "name", "nameAr"], properties: namePair };
  const variationProps = { ...namePair, price: money(), isActive: { type: "boolean" } };
  schemas.Product = {
    type: "object",
    required: ["id", "name", "nameAr", "categoryId", "categoryName", "categoryNameAr", "isActive", "image", "variations", "createdAt"],
    properties: {
      ...namePair,
      categoryId: { type: "string" },
      categoryName: { type: "string" },
      categoryNameAr: { type: "string" },
      isActive: { type: "boolean" },
      image: { type: "string", format: "uri", nullable: true },
      variations: { type: "array", items: { type: "object", required: Object.keys(variationProps), properties: variationProps } },
      createdAt: { type: "string", format: "date-time" },
    },
  };
  const itemProps = {
    productName: { type: "string" },
    productNameAr: { type: "string" },
    variationName: { type: "string" },
    variationNameAr: { type: "string" },
    quantity: { type: "integer" },
    unitPrice: money("Snapshot at payment time"),
    lineTotal: money(),
  };
  schemas.PurchaseItem = { type: "object", required: Object.keys(itemProps), properties: itemProps };
  schemas.PayResult = {
    type: "object",
    required: ["id", "status", "student", "items", "total", "studentWalletBalance", "createdAt"],
    properties: {
      id: { type: "string" },
      status: { type: "string", enum: ["accepted"] },
      student: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          studentCode: { type: "string" },
          studentImage: { type: "string", format: "uri", nullable: true, description: "The photo to compare with the child" },
        },
      },
      items: {
        type: "array",
        items: { allOf: [ref("PurchaseItem"), { type: "object", properties: { productId: { type: "string" }, variationId: { type: "string" } } }] },
      },
      total: money(),
      studentWalletBalance: money(),
      createdAt: { type: "string", format: "date-time" },
    },
  };
  schemas.ParentPurchase = {
    type: "object",
    required: ["id", "studentId", "studentName", "status", "rejectReason", "department", "items", "total", "createdAt"],
    properties: {
      id: { type: "string" },
      studentId: { type: "string" },
      studentName: { type: "string" },
      status: { type: "string", enum: ["accepted", "rejected"] },
      rejectReason: {
        type: "string",
        nullable: true,
        enum: ["Purchase blocked", "Daily limit exceeded", "Insufficient balance", null],
        description: "Null for an accepted purchase",
      },
      department: { type: "object", required: ["id", "name", "nameAr"], properties: namePair },
      items: { type: "array", items: ref("PurchaseItem") },
      total: money(),
      createdAt: { type: "string", format: "date-time" },
    },
  };
  schemas.PurchaseLimit = {
    type: "object",
    required: ["studentId", "dailyLimit", "spentToday", "remaining"],
    properties: {
      studentId: { type: "string" },
      dailyLimit: { ...money("Null = no limit"), nullable: true },
      spentToday: money("Accepted purchases of the current APP_TIMEZONE day, in every department"),
      remaining: { ...money("dailyLimit − spentToday; null without a limit; negative when the limit was lowered below today's spending"), nullable: true },
    },
  };
  schemas.DepartmentTransaction = {
    type: "object",
    required: ["id", "type", "amount", "referenceId", "createdAt"],
    properties: {
      id: { type: "string" },
      type: { type: "string", enum: ["sale", "payoutHold", "payoutRejected"] },
      amount: money("Signed: sale +, payoutHold −, payoutRejected +"),
      referenceId: { type: "string", description: "Purchase id (sale) or payout id" },
      createdAt: { type: "string", format: "date-time" },
    },
  };
  schemas.WalletTransaction = {
    type: "object",
    required: ["id", "type", "amount", "createdAt"],
    properties: {
      id: { type: "string" },
      type: { type: "string", enum: ["charge", "purchase"] },
      amount: money("Always > 0; a charge adds it, a purchase removes it"),
      createdAt: { type: "string", format: "date-time" },
    },
  };
  const blockProps = {
    id: { type: "string" },
    studentId: { type: "string" },
    categoryId: { type: "string", nullable: true },
    categoryName: { type: "string", nullable: true },
    categoryNameAr: { type: "string", nullable: true },
    productId: { type: "string", nullable: true },
    productName: { type: "string", nullable: true },
    productNameAr: { type: "string", nullable: true },
  };
  schemas.PurchaseBlock = { type: "object", required: Object.keys(blockProps), properties: blockProps };

  const deptExample = {
    id: "fd1",
    name: "School Market",
    nameAr: "ماركت المدرسة",
    phone: "+201011112222",
    isOutsource: false,
    logo: null,
    wallet: { availableBalance: 1250.5, pendingPayout: 200 },
    createdAt: "2026-12-20T08:00:00Z",
  };
  const orgRef = { id: "o1", name: "Green School", nameAr: "مدرسة الخضراء" };
  const financialUserExample = {
    id: "fd1",
    name: "School Market",
    nameAr: "ماركت المدرسة",
    phone: "+201011112222",
    logo: null,
    isOutsource: true,
    organization: { ...orgRef, logo: "https://cdn.kidsero.com/uploads/organizations/o1.png" },
  };
  const payoutExample = {
    id: "po1",
    amount: 500,
    status: "pending",
    requestedBy: "organization",
    note: "Week 1",
    financialDepartment: { id: "fd1", name: "School Market", nameAr: "ماركت المدرسة", isOutsource: false },
    organization: orgRef,
    createdAt: "2026-12-21T10:00:00Z",
    decidedAt: null,
    rejectReason: null,
  };
  const categoryExample = { id: "c1", name: "Drinks", nameAr: "مشروبات" };
  const productExample = {
    id: "p1",
    name: "Juice",
    nameAr: "عصير",
    categoryId: "c1",
    categoryName: "Drinks",
    categoryNameAr: "مشروبات",
    isActive: true,
    image: null,
    variations: [{ id: "v1", name: "Large", nameAr: "كبير", price: 12.5, isActive: true }],
    createdAt: "2026-12-20T08:00:00Z",
  };
  const itemExample = {
    productName: "Juice",
    productNameAr: "عصير",
    variationName: "Large",
    variationNameAr: "كبير",
    quantity: 2,
    unitPrice: 12.5,
    lineTotal: 25,
  };
  const braceletBody: JsonObject = {
    type: "object",
    additionalProperties: false,
    required: ["studentCode"],
    properties: { studentCode: { type: "string", maxLength: 191 } },
  };
  const payExample = {
    id: "pu1",
    status: "accepted",
    student: { id: "s1", name: "Ahmed", studentCode: "STU-0001", studentImage: "https://cdn.kidsero.com/uploads/students/s1.jpg" },
    items: [{ productId: "p1", variationId: "v1", ...itemExample }],
    total: 25,
    studentWalletBalance: 75.25,
    createdAt: "2026-12-21T09:30:00Z",
  };
  const parentPurchaseExample = {
    id: "pu1",
    studentId: "s1",
    studentName: "Ahmed",
    status: "accepted",
    rejectReason: null,
    department: { id: "fd1", name: "School Market", nameAr: "ماركت المدرسة" },
    items: [itemExample],
    total: 25,
    createdAt: "2026-12-21T09:30:00Z",
  };
  const purchaseLimitExample = { studentId: "s1", dailyLimit: 50, spentToday: 20, remaining: 30 };
  const blockExample = {
    id: "b1",
    studentId: "s1",
    categoryId: "c1",
    categoryName: "Drinks",
    categoryNameAr: "مشروبات",
    productId: null,
    productName: null,
    productNameAr: null,
  };
  const dateRange = [dateQuery("startDate", true), dateQuery("endDate", true)];
  const optionalDateRange = [dateQuery("startDate", false), dateQuery("endDate", false)];
  const payoutBody = jsonBody(
    {
      type: "object",
      required: ["amount"],
      properties: {
        amount: positiveMoney("> 0, at most 2 decimals, at most availableBalance"),
        note: { type: "string", maxLength: 500, nullable: true },
      },
    },
    { amount: 500, note: "Week 1" }
  );
  const deptProps: JsonObject = {
    name: { type: "string", minLength: 1 },
    nameAr: { type: "string", minLength: 1 },
    phone: { type: "string", minLength: 1, description: "Unique among financial departments" },
    password: { type: "string", minLength: 6, writeOnly: true },
    isOutsource: { type: "boolean" },
    logo: fileOrNull,
  };
  const variationIn: JsonObject = {
    type: "object",
    required: ["name", "nameAr", "price", "isActive"],
    properties: {
      id: { type: "string", description: "PUT: with id → update; without → create; a stored variation left out is deleted (409 if sold)" },
      name: { type: "string" },
      nameAr: { type: "string" },
      price: positiveMoney("> 0, at most 2 decimals"),
      isActive: { type: "boolean" },
    },
  };
  const productProps: JsonObject = {
    name: { type: "string", minLength: 1 },
    nameAr: { type: "string", minLength: 1 },
    categoryId: { type: "string" },
    isActive: { type: "boolean" },
    image: fileOrNull,
    variations: { type: "array", minItems: 1, maxItems: 50, items: variationIn },
  };
  const ft = (s: string) => `Financial App / ${s}`;
  const deptTag = "Organization / Financial Departments";

  Object.assign(paths, {
    // ── Organization (§6.1) ──
    ...buildCrudPaths({
      basePath: "/api/organization/financial-departments",
      tag: deptTag,
      resourceName: "financial department",
      schemaRef: "FinancialDepartment",
      example: deptExample,
      createBodySchema: { type: "object", required: ["name", "nameAr", "phone", "password", "isOutsource"], properties: deptProps },
      createExample: { name: "School Market", nameAr: "ماركت المدرسة", phone: "+201011112222", password: "secret12", isOutsource: false },
      updateBodySchema: {
        type: "object",
        description: "Partial. password optional. isOutsource can change only while no payout is pending (409). wallet is read-only.",
        properties: deptProps,
      },
      updateExample: { name: "Market" },
    }),
    "/api/organization/financial-departments/{id}/payouts": {
      get: {
        tags: [deptTag],
        summary: "Payouts of a department (non-outsource only)",
        description: "Contract v1.3 §6.1. Permission payouts view. 403 for an outsource department.",
        parameters: [pathParam("id"), ...pageParams, payoutStatus],
        responses: { ...okResponse(paginated("Payout", payoutExample)), ...errorResponses([400, 401, 403, 404]) },
      },
      post: {
        tags: [deptTag],
        summary: "Request a payout for a non-outsource department",
        description:
          "Contract v1.3 §6.1. Permission payouts create. 403 for an outsource department; 400 when amount > availableBalance. The amount moves to pendingPayout; requestedBy = organization.",
        parameters: [pathParam("id"), idemHeader(false)],
        requestBody: payoutBody,
        responses: { ...createdResponse(envelope(ref("Payout"), payoutExample)), ...errorResponses([400, 401, 403, 404, 409, 422]) },
      },
    },
    // ── Super admin (§5.4) ──
    "/api/superadmin/payouts": {
      get: {
        tags: ["Super Admin / Payouts"],
        summary: "List payouts",
        parameters: [...pageParams, payoutStatus, queryParam("organizationId", { type: "string" }, "Filter by organization")],
        responses: { ...okResponse(paginated("Payout", payoutExample)), ...errorResponses([400, 401, 403]) },
      },
    },
    "/api/superadmin/payouts/{id}/approve": {
      post: {
        tags: ["Super Admin / Payouts"],
        summary: "Approve a pending payout (the money leaves pendingPayout)",
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope(ref("Payout"), { ...payoutExample, status: "approved", decidedAt: "2026-12-22T09:00:00Z" })),
          ...errorResponses([401, 403, 404, 409]),
        },
      },
    },
    "/api/superadmin/payouts/{id}/reject": {
      post: {
        tags: ["Super Admin / Payouts"],
        summary: "Reject a pending payout (the money returns to availableBalance)",
        parameters: [pathParam("id")],
        requestBody: jsonBody(
          { type: "object", required: ["reason"], properties: { reason: { type: "string", minLength: 1, maxLength: 500 } } },
          { reason: "Bank details missing" }
        ),
        responses: {
          ...okResponse(
            envelope(ref("Payout"), {
              ...payoutExample,
              status: "rejected",
              decidedAt: "2026-12-22T09:00:00Z",
              rejectReason: "Bank details missing",
            })
          ),
          ...errorResponses([400, 401, 403, 404, 409]),
        },
      },
    },
    // ── Financial app (Part 8) ──
    "/api/financial/login": {
      post: {
        tags: [ft("Auth")],
        summary: "Financial department login",
        security: [],
        requestBody: jsonBody(
          { type: "object", required: ["phone", "password"], properties: { phone: { type: "string" }, password: { type: "string" } } },
          { phone: "+201011112222", password: "secret12" }
        ),
        responses: {
          ...okResponse(
            envelope(
              { type: "object", required: ["token", "user"], properties: { token: { type: "string" }, user: ref("FinancialUser") } },
              { token: "eyJ...", user: financialUserExample }
            )
          ),
          ...errorResponses([400, 401, 403]),
          "429": { description: "Too many login attempts" },
        },
      },
    },
    "/api/financial/logout": {
      post: {
        tags: [ft("Auth")],
        summary: "Logout (revokes the token)",
        responses: { ...okResponse(envelope({ type: "object" }, {})), ...errorResponses([401, 403]) },
      },
    },
    "/api/financial/profile": {
      get: {
        tags: [ft("Profile")],
        summary: "Department profile",
        responses: { ...okResponse(envelope(ref("FinancialUser"), financialUserExample)), ...errorResponses([401, 403]) },
      },
      put: {
        tags: [ft("Profile")],
        summary: "Update the profile (isOutsource is not editable: 400)",
        requestBody: jsonBody(
          {
            type: "object",
            additionalProperties: false,
            properties: {
              name: { type: "string" },
              nameAr: { type: "string" },
              phone: { type: "string" },
              password: { type: "string", minLength: 6 },
              logo: fileOrNull,
            },
          },
          { name: "Market" }
        ),
        responses: { ...okResponse(envelope(ref("FinancialUser"), financialUserExample)), ...errorResponses([400, 401, 403, 409]) },
      },
    },
    "/api/financial/dashboard": {
      get: {
        tags: [ft("Dashboard")],
        summary: "Sales and balances between two dates (both required)",
        parameters: dateRange,
        responses: {
          ...okResponse(
            envelope(
              {
                type: "object",
                properties: {
                  salesTotal: money(),
                  ordersCount: { type: "integer" },
                  availableBalance: money(),
                  pendingPayout: money(),
                  productsCount: { type: "integer" },
                  categoriesCount: { type: "integer" },
                },
              },
              { salesTotal: 320.75, ordersCount: 14, availableBalance: 1250.5, pendingPayout: 200, productsCount: 12, categoriesCount: 3 }
            )
          ),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    ...buildCrudPaths({
      basePath: "/api/financial/categories",
      tag: ft("Categories"),
      resourceName: "category",
      schemaRef: "ProductCategory",
      example: categoryExample,
      createBodySchema: { type: "object", required: ["name", "nameAr"], properties: { name: { type: "string" }, nameAr: { type: "string" } } },
      createExample: { name: "Drinks", nameAr: "مشروبات" },
      updateBodySchema: { type: "object", properties: { name: { type: "string" }, nameAr: { type: "string" } } },
      updateExample: { name: "Cold drinks" },
    }),
    ...buildCrudPaths({
      basePath: "/api/financial/products",
      tag: ft("Products"),
      resourceName: "product",
      schemaRef: "Product",
      example: productExample,
      createBodySchema: { type: "object", required: ["name", "nameAr", "categoryId", "isActive", "variations"], properties: productProps },
      createExample: {
        name: "Juice",
        nameAr: "عصير",
        categoryId: "c1",
        isActive: true,
        variations: [{ name: "Large", nameAr: "كبير", price: 12.5, isActive: true }],
      },
      updateBodySchema: { type: "object", description: "Partial. variations, when sent, is synced (see id).", properties: productProps },
      updateExample: { isActive: false },
      extraListParams: [
        queryParam("categoryId", { type: "string" }, "Filter by category"),
        queryParam("isActive", { type: "string", enum: ["true", "false"] }, "Filter by isActive"),
      ],
    }),
    "/api/financial/pay/scan": {
      post: {
        tags: [ft("Pay")],
        summary: "Show the child a bracelet belongs to, with the photo (no charge)",
        description:
          "Contract §8.5. First step of a sale: the cashier compares studentImage with the child, then calls POST /pay to charge or POST /pay/reject. Nothing is stored. 404 unknown code or another organization, 403 Pro plan required. Blocks, the daily limit and the balance need the items and are checked by POST /pay.",
        requestBody: jsonBody(braceletBody, { studentCode: "STU-0001" }),
        responses: {
          ...okResponse(
            envelope(
              { type: "object", required: ["student"], properties: { student: (schemas.PayResult as { properties: JsonObject }).properties.student as JsonObject } },
              { student: payExample.student }
            )
          ),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
    },
    "/api/financial/pay/reject": {
      post: {
        tags: [ft("Pay")],
        summary: "Refuse a scanned bracelet: the person is not the child in the photo",
        description:
          "Contract §8.5. No charge and no purchase. Every linked parent gets a braceletUsedByOther notification (and push). Accepted also when no parent is linked. 404 unknown code or another organization.",
        requestBody: jsonBody(braceletBody, { studentCode: "STU-0001" }),
        responses: { ...okResponse(envelope({ type: "object" }, {})), ...errorResponses([400, 401, 403, 404]) },
      },
    },
    "/api/financial/pay": {
      post: {
        tags: [ft("Pay")],
        summary: "Charge a student's wallet by studentCode (one transaction)",
        description:
          "Contract v1.3 §8.5 and v1.5 §14A.2: the student is found by studentCode (read from the bracelet as NDEF text, or typed) and must be in the department's organization. braceletNfcId is no longer accepted (400, strict body). Check order: 400 body, 404 student code (unknown or another organization), 403 Pro plan required, 403 Purchase blocked, 400 inactive or foreign variation, 400 Daily limit exceeded (v1.6 §17), 400 Insufficient balance. The wallet is decremented with a conditional update and is never overdrawn. Purchase blocked, Daily limit exceeded and Insufficient balance are stored as a rejected purchase (no money moves, the Idempotency-Key stays unused). The Daily limit exceeded body also has data { dailyLimit, spentToday, remaining }.",
        parameters: [idemHeader(true)],
        requestBody: jsonBody(
          {
            type: "object",
            additionalProperties: false,
            required: ["studentCode", "items"],
            properties: {
              studentCode: { type: "string", maxLength: 191, description: "The student's studentCode (v1.5)" },
              items: {
                type: "array",
                minItems: 1,
                maxItems: 100,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["productId", "variationId", "quantity"],
                  properties: {
                    productId: { type: "string" },
                    variationId: { type: "string" },
                    quantity: { type: "integer", minimum: 1, maximum: 1000 },
                  },
                },
              },
            },
          },
          { studentCode: "STU-0001", items: [{ productId: "p1", variationId: "v1", quantity: 2 }] }
        ),
        responses: { ...createdResponse(envelope(ref("PayResult"), payExample)), ...errorResponses([400, 401, 403, 404, 409, 422]) },
      },
    },
    "/api/financial/wallet": {
      get: {
        tags: [ft("Wallet")],
        summary: "Department balances",
        responses: {
          ...okResponse(envelope(ref("DepartmentWallet"), { availableBalance: 1250.5, pendingPayout: 200 })),
          ...errorResponses([401, 403]),
        },
      },
    },
    "/api/financial/wallet/transactions": {
      get: {
        tags: [ft("Wallet")],
        summary: "Department ledger",
        parameters: [...pageParams, ...optionalDateRange],
        responses: {
          ...okResponse(
            paginated("DepartmentTransaction", { id: "dt1", type: "sale", amount: 25, referenceId: "pu1", createdAt: "2026-12-21T09:30:00Z" })
          ),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    "/api/financial/payouts": {
      get: {
        tags: [ft("Payouts")],
        summary: "This department's payouts (outsource only)",
        description: "403 \"The organization requests payouts for this department\" for a non-outsource department.",
        parameters: [...pageParams, payoutStatus],
        responses: { ...okResponse(paginated("Payout", { ...payoutExample, requestedBy: "department" })), ...errorResponses([400, 401, 403]) },
      },
      post: {
        tags: [ft("Payouts")],
        summary: "Request a payout (outsource only)",
        description: "403 for a non-outsource department; 400 when amount > availableBalance.",
        parameters: [idemHeader(false)],
        requestBody: payoutBody,
        responses: {
          ...createdResponse(envelope(ref("Payout"), { ...payoutExample, requestedBy: "department" })),
          ...errorResponses([400, 401, 403, 409, 422]),
        },
      },
    },
    "/api/financial/reports": {
      get: {
        tags: [ft("Reports")],
        summary: "Sales by category and by product variation",
        parameters: dateRange,
        responses: {
          ...okResponse(
            envelope(
              {
                type: "object",
                properties: {
                  totalSales: money(),
                  ordersCount: { type: "integer" },
                  byCategory: { type: "array", items: { type: "object" } },
                  byProduct: { type: "array", items: { type: "object" } },
                },
              },
              {
                totalSales: 25,
                ordersCount: 1,
                byCategory: [{ categoryId: "c1", name: "Drinks", nameAr: "مشروبات", quantity: 2, total: 25 }],
                byProduct: [
                  {
                    productId: "p1",
                    name: "Juice",
                    nameAr: "عصير",
                    variationId: "v1",
                    variationName: "Large",
                    variationNameAr: "كبير",
                    quantity: 2,
                    total: 25,
                  },
                ],
              }
            )
          ),
          ...errorResponses([400, 401, 403]),
        },
      },
    },
    // ── Parent (§9.2–§9.5), all behind the financial Pro gate (403 Pro plan required) ──
    "/api/parents/wallet": {
      get: {
        tags: ["Parent App / Wallet"],
        summary: "Wallet balance of a linked child",
        parameters: [queryParam("studentId", { type: "string" }, "Linked child", true)],
        responses: {
          ...okResponse(
            envelope(
              { type: "object", properties: { studentId: { type: "string" }, studentName: { type: "string" }, walletBalance: money() } },
              { studentId: "s1", studentName: "Ahmed", walletBalance: 75.25 }
            )
          ),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
    },
    "/api/parents/wallet/charge": {
      post: {
        tags: ["Parent App / Wallet"],
        summary: "Charge a child's wallet via a payment method (manual or integration)",
        description:
          "Manual method: receipt (image) required, creates a pending payment for superadmin approval (wallet is credited upon approval). Integration method: no receipt, creates a processing payment and returns Paymob checkout (wallet is credited when the verified callback arrives).",
        parameters: [idemHeader(false)],
        requestBody: jsonBody(
          {
            type: "object",
            additionalProperties: false,
            required: ["studentId", "amount", "paymentMethodId"],
            properties: {
              studentId: { type: "string" },
              amount: positiveMoney("> 0, at most 2 decimals"),
              paymentMethodId: { type: "string" },
              receipt: { allOf: [ref("FileUpload")], nullable: true, description: "Required for manual payment method; null/omitted for integration." },
            },
          },
          { studentId: "s1", amount: 100.25, paymentMethodId: "pm-manual", receipt: { fileName: "receipt.png", mimeType: "image/png", base64: TINY_PNG_BASE64 } }
        ),
        responses: {
          ...createdResponse(
            envelope(
              {
                type: "object",
                properties: {
                  paymentId: { type: "string" },
                  studentId: { type: "string" },
                  status: { type: "string", enum: ["pending", "processing"] },
                  amount: money(),
                  paymentMethod: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      name: { type: "string" },
                      type: { type: "string", enum: ["manual", "integration"] },
                    },
                  },
                  receipt: { type: "string", nullable: true },
                  checkout: {
                    type: "object",
                    nullable: true,
                    description: "Present only for integration payment methods",
                    properties: {
                      paymentMethodId: { type: "string" },
                      publicKey: { type: "string" },
                      integrationId: { type: "string" },
                      environment: { type: "string", enum: ["test", "live"] },
                      clientSecret: { type: "string" },
                      checkoutUrl: { type: "string" },
                    },
                  },
                },
              },
              {
                paymentId: "6f1c2b9e-1d3a-4c55-9a51-0d6f4b7f0a11",
                studentId: "s1",
                status: "pending",
                amount: 100.25,
                paymentMethod: { id: "pm-manual", name: "Bank transfer", type: "manual" },
                receipt: "https://api.kidsero.com/uploads/receipts/r.png",
              }
            )
          ),
          ...errorResponses([400, 401, 403, 404, 409, 422, 502, 503]),
        },
      },
    },
    "/api/parents/wallet/transactions": {
      get: {
        tags: ["Parent App / Wallet"],
        summary: "Wallet ledger of a linked child",
        parameters: [queryParam("studentId", { type: "string" }, "Linked child", true), ...pageParams, ...optionalDateRange],
        responses: {
          ...okResponse(paginated("WalletTransaction", { id: "wt1", type: "charge", amount: 100.25, createdAt: "2026-12-21T08:00:00Z" })),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
    },
    "/api/parents/departments": {
      get: {
        tags: ["Parent App / Shop"],
        summary: "Financial departments of the linked children's current organizations",
        responses: {
          ...okResponse(
            envelope({ type: "array", items: { type: "object" } }, [
              {
                id: "fd1",
                name: "School Market",
                nameAr: "ماركت المدرسة",
                logo: null,
                organizationId: "o1",
                organizationName: "Green School",
                organizationNameAr: "مدرسة الخضراء",
              },
            ])
          ),
          ...errorResponses([401, 403]),
        },
      },
    },
    "/api/parents/departments/{id}/products": {
      get: {
        tags: ["Parent App / Shop"],
        summary: "Active products with isBlocked for the child",
        description: "404 if the department is not in the current organization of the child. Products without an active variation are hidden.",
        parameters: [
          pathParam("id"),
          queryParam("studentId", { type: "string" }, "Linked child", true),
          queryParam("categoryId", { type: "string" }, "Filter by category"),
        ],
        responses: {
          ...okResponse(
            envelope({ type: "array", items: { type: "object" } }, [
              {
                id: "p1",
                name: "Juice",
                nameAr: "عصير",
                image: null,
                categoryId: "c1",
                categoryName: "Drinks",
                categoryNameAr: "مشروبات",
                isBlocked: false,
                variations: [{ id: "v1", name: "Large", nameAr: "كبير", price: 12.5, isBlocked: false }],
              },
            ])
          ),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
    },
    "/api/parents/departments/{id}/categories": {
      get: {
        tags: ["Parent App / Shop"],
        summary: "Categories of a department",
        description: "404 unless the department belongs to the current organization of at least one linked child.",
        parameters: [pathParam("id")],
        responses: {
          ...okResponse(envelope({ type: "array", items: ref("ProductCategory") }, [categoryExample])),
          ...errorResponses([401, 403, 404]),
        },
      },
    },
    "/api/parents/blocks": {
      get: {
        tags: ["Parent App / Shop"],
        summary: "This parent's blocks for a child",
        parameters: [queryParam("studentId", { type: "string" }, "Linked child", true)],
        responses: {
          ...okResponse(envelope({ type: "array", items: ref("PurchaseBlock") }, [blockExample])),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
      post: {
        tags: ["Parent App / Shop"],
        summary: "Block a category or a product for a child",
        description:
          "Exactly one of categoryId / productId (the other null). 404 when the target is not in the child's organization; 409 when it is already blocked.",
        requestBody: jsonBody(
          {
            type: "object",
            additionalProperties: false,
            required: ["studentId"],
            properties: {
              studentId: { type: "string" },
              categoryId: { type: "string", nullable: true },
              productId: { type: "string", nullable: true },
            },
          },
          { studentId: "s1", categoryId: "c1", productId: null }
        ),
        responses: { ...createdResponse(envelope(ref("PurchaseBlock"), blockExample)), ...errorResponses([400, 401, 403, 404, 409]) },
      },
    },
    "/api/parents/blocks/{id}": {
      delete: {
        tags: ["Parent App / Shop"],
        summary: "Remove one of this parent's blocks",
        parameters: [pathParam("id")],
        responses: { ...okResponse(envelope({ type: "object" }, {})), ...errorResponses([401, 403, 404]) },
      },
    },
    "/api/parents/purchases": {
      get: {
        tags: ["Parent App / Shop"],
        summary: "Purchase history of a linked child (accepted and rejected)",
        parameters: [queryParam("studentId", { type: "string" }, "Linked child", true), ...pageParams, ...optionalDateRange],
        responses: { ...okResponse(paginated("ParentPurchase", parentPurchaseExample)), ...errorResponses([400, 401, 403, 404]) },
      },
    },
    "/api/parents/purchase-limits": {
      get: {
        tags: ["Parent App / Shop"],
        summary: "Daily purchase limit of a linked child (contract v1.6 §17)",
        parameters: [queryParam("studentId", { type: "string" }, "Linked child", true)],
        responses: {
          ...okResponse(envelope(ref("PurchaseLimit"), purchaseLimitExample)),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
      put: {
        tags: ["Parent App / Shop"],
        summary: "Set or remove the daily purchase limit of a linked child (contract v1.6 §17)",
        description: "One limit per child, shared by all linked parents. null removes it.",
        requestBody: jsonBody(
          {
            type: "object",
            additionalProperties: false,
            required: ["studentId", "dailyLimit"],
            properties: { studentId: { type: "string" }, dailyLimit: { ...positiveMoney("Null removes the limit"), nullable: true } },
          },
          { studentId: "s1", dailyLimit: 50 }
        ),
        responses: {
          ...okResponse(envelope(ref("PurchaseLimit"), purchaseLimitExample)),
          ...errorResponses([400, 401, 403, 404]),
        },
      },
    },
  });

  // The financial app uses its own bearer scheme (login stays public).
  for (const [p, item] of Object.entries(paths)) {
    if (!p.startsWith("/api/financial") || p === "/api/financial/login") continue;
    for (const op of Object.values(item as Record<string, JsonObject>)) op.security = securedFinancial;
  }
}


// ── Contract v1.6 §15: import rows (the row schema comes from the code) ──
{
  const schemas = components.schemas as Record<string, JsonObject>;
  schemas.ImportResult = {
    type: "object",
    required: ["created", "failed"],
    properties: {
      created: { type: "integer" },
      failed: {
        type: "array",
        items: {
          type: "object",
          required: ["row", "errors"],
          properties: {
            row: { type: "integer", minimum: 1, description: "Position of the record, starting at 1 (blank sheet rows are not counted)" },
            excelRow: { type: "integer", description: "Only for an uploaded file (extension): the row number shown in Excel" },
            errors: {
              type: "array",
              items: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } } },
            },
          },
        },
      },
    },
  };
  const targets: Array<[string, string, string, keyof typeof importRowSchemas]> = [
    ["/api/organization/students", "Organization / Students", "students", "students"],
    ["/api/organization/drivers", "Organization / Drivers", "drivers", "drivers"],
    ["/api/organization/coordinators", "Organization / Coordinators", "coordinators", "coordinators"],
    ["/api/organization/vehicles", "Organization / Vehicles", "vehicles", "vehicles"],
    ["/api/organization/pickup-points", "Organization / Pickup Points", "pickup_points", "pickupPoints"],
    ["/api/organization/admin", "Organization / Admins", "admins", "admins"],
    ["/api/superadmin/country", "Super Admin / Countries", "countries", "countries"],
    ["/api/superadmin/city", "Super Admin / Cities", "cities", "cities"],
    ["/api/superadmin/organization/type", "Super Admin / Organization Types", "organization_types", "orgTypes"],
    ["/api/superadmin/vehicle/type", "Super Admin / Vehicle Types", "vehicle_types", "vehicleTypes"],
    ["/api/superadmin/organization", "Super Admin / Organizations", "organizations", "organizations"],
    ["/api/superadmin/admin", "Super Admin / Admins", "admins", "admins"],
  ];
  for (const [base, fallbackTag, permission, key] of targets) {
    const row = z.toJSONSchema(importRowSchemas[key], { io: "input", target: "openapi-3.0", unrepresentable: "any" }) as JsonObject;
    const listOp = (paths[base] as Record<string, JsonObject> | undefined)?.get;
    (paths as JsonObject)[`${base}/template`] = {
      get: {
        tags: listOp?.tags ?? [fallbackTag],
        summary: `Download the Excel template of the ${permission.replace("_", " ")} import`,
        description: `Extension. Fill the Data sheet and send the file to ${base}/import. The columns are the import columns; list columns are dropdowns with the caller's current records. Permission: ${permission} create.`,
        "x-extension": true,
        responses: {
          200: {
            description: "Excel file (attachment)",
            content: { [XLSX_MIME]: { schema: { type: "string", format: "binary" } } },
          },
          ...errorResponses([401, 403]),
        },
      },
    };
    (paths as JsonObject)[`${base}/import`] = {
      post: {
        tags: listOp?.tags ?? [fallbackTag],
        summary: `Import ${permission.replace("_", " ")} from table rows (contract v1.6 §15)`,
        description: `At most ${MAX_IMPORT_ROWS} rows. Each row follows the rules of the create endpoint and is saved on its own: a failed row never stops the others. Files are not imported. Blank cells count as missing; an unknown column fails its row. Extension: send file (the filled template, .xlsx, at most 2 MB) instead of rows; a list column accepts the id or the name shown in the template. A wrong file or wrong headers → 400 and nothing is imported. Permission: ${permission} create.`,
        requestBody: jsonBody({
          oneOf: [
            {
              type: "object",
              required: ["rows"],
              properties: { rows: { type: "array", minItems: 1, maxItems: MAX_IMPORT_ROWS, items: row } },
            },
            {
              type: "object",
              required: ["file"],
              properties: { file: ref("FileUpload") },
            },
          ],
        }),
        responses: {
          ...okResponse(
            envelope(ref("ImportResult"), {
              created: 18,
              failed: [{ row: 4, errors: [{ field: "phone", message: "phone is required" }] }],
            })
          ),
          ...errorResponses([400, 401, 403]),
        },
      },
    };
  }
}

// ── Contract v1.7 §19–§23: Aboneh (request bodies come from the code) ──
{
  const schemas = components.schemas as Record<string, JsonObject>;
  /** A schema with the shape of an example; null becomes a nullable value. */
  const schemaOf = (v: unknown): JsonObject => {
    if (v === null) return { nullable: true };
    if (Array.isArray(v)) return { type: "array", items: v.length > 0 ? schemaOf(v[0]) : {} };
    if (typeof v === "object") {
      return { type: "object", properties: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, schemaOf(x)])) };
    }
    return { type: typeof v };
  };
  const body = (schema: z.ZodType, example: unknown) =>
    jsonBody(z.toJSONSchema(schema, { io: "input", target: "openapi-3.0", unrepresentable: "any" }) as JsonObject, example);

  const organization = { id: "ab1", name: "City Ride", nameAr: "سيتي رايد" };
  const driver = { id: "d1", name: "Omar" };
  const vehicle = { id: "v1", busNum: "12", maxSeats: 14 };
  const identity = {
    name: "City Ride", nameAr: "سيتي رايد", email: "city@aboneh.com", phone: "+201000000010", address: "12 Street",
    addressAr: "12 شارع", cityId: "c1", countryId: "ctr1", status: "active", billingModel: "percentage", percentage: 10,
  };
  const examples = {
    AbonehOrganization: {
      id: "ab1", ...identity, cityName: "Cairo", cityNameAr: "القاهرة", countryName: "Egypt", countryNameAr: "مصر",
      orgTypeCode: "aboneh", planId: null, fixedPeriod: null, fixedAmount: null, logo: null,
    },
    AbonehSubscription: {
      id: "sr1", status: "pending",
      student: { id: "s1", name: "Ahmed", studentCode: "STU-0001" },
      parent: { id: "pr1", name: "Hassan", phone: "+201222222222" },
      trip: { id: "t1", rideName: "Morning Route 1", rideNameAr: "رحلة الصباح 1", price: 500 },
      driver, vehicle: { ...vehicle, availableSeats: 3 }, price: 500,
      createdAt: "2026-12-14T09:00:00.000Z", decidedAt: null, rejectReason: null,
    },
    AbonehDriverTrips: {
      driver: { ...driver, phone: "+201000000099", image: null, kind: "organization" },
      organization,
      vehicle: { ...vehicle, plateNum: "ABC123", availableSeats: 3 },
      trips: [
        {
          id: "t1", rideName: "Morning Route 1", rideNameAr: "رحلة الصباح 1", rideType: "morning", startTime: "07:00",
          routeName: "Route 1", routeNameAr: "الخط 1", price: 500, availableSeats: 3,
        },
      ],
    },
    RideOfferReply: {
      id: "rp1", price: 90, note: "Door to school", status: "pending", from: "organization", organization, driver, vehicle,
      createdAt: "2026-12-14T09:00:00.000Z",
    },
    SchoolBusRequest: {
      id: "sb1", status: "pending", student: { id: "s1", name: "Ahmed" },
      organization: { id: "o1", name: "Future School", nameAr: "مدرسة المستقبل" },
      trip: { id: "t9", rideName: "Morning Route 1", rideNameAr: "رحلة الصباح 1", date: "2026-12-20" },
    },
    DriverWallet: { driverId: "d1", balance: 200 },
  };
  const offerRequest = {
    pickup: { address: "12 Street, Nasr City", lat: 30.0561, lng: 31.3301 },
    destination: { address: "Future School", lat: 30.07, lng: 31.34 },
    suggestedPrice: 80, date: "2026-12-20", time: "07:15",
  };
  const offer = { id: "ro1", status: "open", ...offerRequest, createdAt: "2026-12-14T09:00:00.000Z" };
  const allExamples: Record<string, unknown> = {
    ...examples,
    RideOffer: { ...offer, student: { id: "s1", name: "Ahmed" }, replies: [examples.RideOfferReply] },
    RideOfferForOrganization: { ...offer, myReply: examples.RideOfferReply },
  };
  for (const [name, example] of Object.entries(allExamples)) schemas[name] = schemaOf(example);

  const one = (name: string) => envelope(ref(name), allExamples[name]);
  const list = (name: string) => envelope({ type: "array", items: ref(name) }, [allExamples[name]]);
  const page = (name: string) => paginated(name, allExamples[name]);
  const pageParams = [
    queryParam("page", { type: "integer", minimum: 1 }, "Page number"),
    queryParam("limit", { type: "integer", minimum: 1, maximum: 100 }, "Page size"),
  ];
  const enumParam = (name: string, values: string[]) => queryParam(name, { type: "string", enum: values }, `Filter by ${name}`);
  const subscriptionStatus = enumParam("status", ["pending", "accepted", "rejected", "canceled"]);

  const op = (
    tag: string,
    summary: string,
    response: JsonObject,
    errors: number[],
    extra: { description?: string; parameters?: JsonObject[]; requestBody?: JsonObject; created?: boolean; extension?: boolean } = {}
  ): JsonObject => ({
    tags: [tag],
    summary,
    ...(extra.description ? { description: extra.description } : {}),
    ...(extra.parameters ? { parameters: extra.parameters } : {}),
    ...(extra.requestBody ? { requestBody: extra.requestBody } : {}),
    ...(extra.extension ? { "x-extension": true } : {}),
    responses: { ...(extra.created ? createdResponse(response) : okResponse(response)), ...errorResponses(errors) },
  });

  const SA = "Super Admin / Aboneh";
  const ORG = "Organization / Aboneh";
  const PARENT = "Parent App / Aboneh";
  const idParam = [pathParam("id")];
  const replyParams = [pathParam("id"), pathParam("replyId")];

  Object.assign(paths as JsonObject, {
    "/api/superadmin/aboneh": {
      get: op(SA, "Aboneh organizations (contract v1.7 §19)", page("AbonehOrganization"), [400, 401, 403], {
        description: "Permission: aboneh view.",
        parameters: [
          ...pageParams,
          queryParam("search", { type: "string" }, "Name, email or phone"),
          enumParam("status", ["active", "inActive"]),
          enumParam("billingModel", ["fixed", "percentage"]),
        ],
      }),
      post: op(SA, "Create an Aboneh organization", one("AbonehOrganization"), [400, 401, 403, 409], {
        created: true,
        description:
          "fixed needs fixedPeriod and fixedAmount; percentage needs percentage (at most 100). Fields of the other model, planId and the school collection fields → 400. Permission: aboneh create.",
        requestBody: body(createAbonehSchema, { ...identity, password: "123456", logo: null }),
      }),
    },
    "/api/superadmin/aboneh/{id}": {
      get: op(SA, "One Aboneh organization", one("AbonehOrganization"), [401, 403, 404], {
        description: "404 for a school. Permission: aboneh view.",
        parameters: idParam,
      }),
      put: op(SA, "Update an Aboneh organization", one("AbonehOrganization"), [400, 401, 403, 404, 409], {
        description: "Changing billingModel clears the fields of the other model. Permission: aboneh update.",
        parameters: idParam,
        requestBody: body(updateAbonehSchema, { billingModel: "fixed", fixedPeriod: "monthly", fixedAmount: 900 }),
      }),
      delete: op(SA, "Delete an Aboneh organization", envelope({ type: "object" }, {}), [401, 403, 404, 409], {
        description: "409 with drivers, vehicles or an accepted subscription. Permission: aboneh delete.",
        parameters: idParam,
      }),
    },
    "/api/organization/subscription-requests": {
      get: op(ORG, "Requests to join this Aboneh's trips (contract v1.7 §20)", page("AbonehSubscription"), [400, 401, 403], {
        description: "Aboneh organizations only. Permission: subscription_requests view.",
        parameters: [...pageParams, subscriptionStatus],
      }),
    },
    "/api/organization/subscription-requests/{id}/accept": {
      post: op(ORG, "Accept a subscription request", one("AbonehSubscription"), [401, 403, 404, 409], {
        description: "No body. Seats the student on the trip. 409 when no seat is left or the request is not pending. Permission: subscription_requests update.",
        parameters: idParam,
      }),
    },
    "/api/organization/subscription-requests/{id}/reject": {
      post: op(ORG, "Reject a subscription request", one("AbonehSubscription"), [400, 401, 403, 404, 409], {
        description: "Permission: subscription_requests update.",
        parameters: idParam,
        requestBody: body(rejectSubscriptionRequestSchema, { reason: "This route is full" }),
      }),
    },
    "/api/organization/drivers/{id}/wallet": {
      get: op(ORG, "Driver wallet", one("DriverWallet"), [401, 403, 404], {
        description: "Aboneh organizations only. Permission: driver_wallets view.",
        parameters: idParam,
      }),
      post: op(
        ORG,
        "Add revenue to a driver wallet",
        envelope(schemaOf({ ...examples.DriverWallet, note: "Week revenue", createdAt: "" }), {
          ...examples.DriverWallet,
          note: "Week revenue",
          createdAt: "2026-12-14T09:00:00.000Z",
        }),
        [400, 401, 403, 404, 409, 422],
        {
          created: true,
          description: "Permission: driver_wallets create.",
          parameters: [
            ...idParam,
            { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string" }, description: "Same key + same body returns the stored response" },
          ],
          requestBody: body(addDriverRevenueSchema, { amount: 200, note: "Week revenue" }),
        }
      ),
    },
    "/api/organization/ride-offers": {
      get: op(ORG, "Ride offers to answer", page("RideOfferForOrganization"), [400, 401, 403], {
        extension: true,
        description: "Extension: open offers plus those this organization answered. The child and the parent are not shown. Permission: ride_offers view.",
        parameters: pageParams,
      }),
    },
    "/api/organization/ride-offers/{id}/replies": {
      post: op(ORG, "Reply to a ride offer (contract v1.7 §22)", one("RideOfferReply"), [400, 401, 403, 404, 409], {
        created: true,
        description: "One reply per organization. 409 for a second reply or a closed offer. Permission: ride_offers create.",
        parameters: idParam,
        requestBody: body(createRideOfferReplySchema, { price: 90, driverId: "d1", vehicleId: "v1", note: "Door to school" }),
      }),
    },
    "/api/parents/aboneh": {
      get: op(PARENT, "Aboneh drivers with at least one trip (contract v1.7 §21)", list("AbonehDriverTrips"), [401, 403], {
        description: "vehicle.availableSeats is the number of seats of its most open trip; seats are counted per trip.",
      }),
    },
    "/api/parents/aboneh-subscriptions": {
      get: op(PARENT, "Subscriptions of the linked children", list("AbonehSubscription"), [400, 401, 403, 404], {
        description: "trip is null for a subscription that came from a ride offer; price is the agreed price.",
        parameters: [queryParam("studentId", { type: "string" }, "Linked child"), subscriptionStatus],
      }),
      post: op(PARENT, "Ask to join an Aboneh trip", one("AbonehSubscription"), [400, 401, 403, 404, 409], {
        created: true,
        description: "409 when the child already has a pending or accepted subscription for this trip, or no seat is left.",
        requestBody: body(createAbonehSubscriptionSchema, { studentId: "s1", tripId: "t1" }),
      }),
    },
    "/api/parents/ride-offers": {
      get: op(PARENT, "The caller's ride offers", page("RideOffer"), [400, 401, 403], {
        extension: true,
        description: "Extension.",
        parameters: [...pageParams, queryParam("studentId", { type: "string" }, "Filter by child")],
      }),
      post: op(PARENT, "Offer a ride (contract v1.7 §22)", one("RideOffer"), [400, 401, 403, 404], {
        created: true,
        requestBody: body(createRideOfferSchema, { studentId: "s1", ...offerRequest }),
      }),
    },
    "/api/parents/ride-offers/{id}": {
      get: op(PARENT, "One ride offer with its replies", one("RideOffer"), [401, 403, 404], { parameters: idParam }),
    },
    "/api/parents/ride-offers/{id}/replies/{replyId}/accept": {
      post: op(PARENT, "Accept a reply", one("RideOffer"), [401, 403, 404, 409], {
        description: "No body. Every other reply becomes declined and the child gets an accepted Aboneh subscription at the reply price.",
        parameters: replyParams,
      }),
    },
    "/api/parents/ride-offers/{id}/replies/{replyId}/reject": {
      post: op(PARENT, "Reject a reply", one("RideOffer"), [401, 403, 404, 409], {
        description: "No body. The offer stays open.",
        parameters: replyParams,
      }),
    },
    "/api/parents/school-bus-requests": {
      get: op(PARENT, "Pending school bus requests (contract v1.7 §23)", list("SchoolBusRequest"), [401, 403]),
    },
    "/api/parents/school-bus-requests/{id}/accept": {
      post: op(PARENT, "Put the child on the school trip", one("SchoolBusRequest"), [401, 403, 404, 409], {
        description: "No body. Cancels the child's accepted Aboneh subscriptions. 409 while the child is on an Aboneh trip in progress.",
        parameters: idParam,
      }),
    },
    "/api/parents/school-bus-requests/{id}/reject": {
      post: op(PARENT, "Keep the child off the school trip", one("SchoolBusRequest"), [401, 403, 404, 409], {
        description: "No body. The Aboneh subscription stays.",
        parameters: idParam,
      }),
    },
  });

  // Trips: price on an Aboneh trip, and what a school sees of §23.
  const trip = (schemas.Trip as { properties: Record<string, JsonObject> }).properties;
  trip.price = { type: "number", description: "Aboneh trips only (contract v1.7 §20)" };
  const tripStudent = (trip.students as { items?: { properties?: Record<string, JsonObject> } }).items?.properties;
  if (tripStudent) {
    tripStudent.status = { type: "string", enum: ["seated", "pendingParent"], description: "pendingParent: waiting for the parent (§23), not seated" };
  }
  for (const [p, method] of [["/api/organization/trips", "post"], ["/api/organization/trips/{id}", "put"]] as const) {
    const request = (paths[p] as Record<string, JsonObject>)[method]!.requestBody as {
      content: Record<string, { schema: { properties: JsonObject } }>;
    };
    request.content["application/json"]!.schema.properties.price = {
      type: "number",
      description: "Aboneh trips: greater than 0, required on create. School trips: 400.",
    };
  }
  trip.removedStudents = {
    type: "array",
    items: {
      type: "object",
      properties: {
        studentId: { type: "string" },
        status: { type: "string", enum: ["removed"] },
        reason: { type: "string", example: "The parent removed the student" },
      },
    },
  };
}

// Contract v1.3 Phase 4: the HTTP actions that also send a trip:status socket event.
{
  const socketNote = (p: string, method: string, text: string) => {
    const op = (paths[p] as Record<string, JsonObject>)[method]!;
    op.description = `${op.description ? `${op.description as string} ` : ""}${text}`;
  };
  const status = (stop: string) =>
    `On success the server also sends the Socket.IO event trip:status (${stop}) to the organization room and to parents with tracking (docs/SOCKET_EVENTS.md).`;
  socketNote("/api/drivers/trip/start", "post", status("morning: stop 1 approaching; afternoon: null stop"));
  socketNote("/api/drivers/trip/end", "post", status("null stop"));
  socketNote("/api/drivers/trip/pickup-point/arrive", "post", status("that stop, arrived"));
  socketNote("/api/drivers/trip/pickup-point/complete", "post", status("that stop, completed"));
  socketNote("/api/drivers/trip/pickup-point/boarding", "post", status("that stop, arrived") + " Changed students also get student:attendance.");
  socketNote("/api/drivers/trip/students/arrived-home", "post", status("null stop") + " Each student also gets student:attendance.");
}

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
    description:
      "Multi-tenant school-bus and trip management backend API. Live tracking uses Socket.IO on the same host (path /socket.io, same access token in the handshake): driver location:update; server events trip:location, trip:status, student:attendance and transfer:request. Socket.IO is not described by OpenAPI; see docs/SOCKET_EVENTS.md.",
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
    { name: "Financial App", description: "Contract v1.3 Part 8: the financial department app (financialAuth)" },
    { name: "Payments / Webhooks", description: "Public payment-gateway callback (contract v1.4 §11.5)" },
    { name: "Super Admin / Payment Methods", description: "Contract v1.4 §11: manual and integration payment methods; gateway secrets are write-only" },
    { name: "Super Admin / Parent Payments", description: "Contract v1.4 §11.5: parent plan payments, manual approval" },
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
  const countsByPanel = { superadmin: 0, organization: 0, drivers: 0, parents: 0, financial: 0, payments: 0 };

  for (const [p, methodsObj] of Object.entries(paths)) {
    for (const m of Object.keys(methodsObj as Record<string, unknown>)) {
      const key = `${m.toUpperCase()} ${p}`;
      openApiRoutes.add(key);
      if (p.startsWith("/api/superadmin")) countsByPanel.superadmin++;
      else if (p.startsWith("/api/organization")) countsByPanel.organization++;
      else if (p.startsWith("/api/drivers")) countsByPanel.drivers++;
      else if (p.startsWith("/api/parents")) countsByPanel.parents++;
      else if (p.startsWith("/api/financial")) countsByPanel.financial++;
      else if (p.startsWith("/api/payments")) countsByPanel.payments++;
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
