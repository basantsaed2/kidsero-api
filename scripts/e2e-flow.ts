import "dotenv/config";
import { io as ioClient, Socket as ClientSocket } from "socket.io-client";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const SUPERADMIN_EMAIL = process.env.SEED_SUPERADMIN_EMAIL ?? "admin@kidsero.com";
const SUPERADMIN_PASSWORD = process.env.SEED_SUPERADMIN_PASSWORD ?? "ChangeMe123!";
const TZ = process.env.TZ ?? "Africa/Cairo";

// Valid 1x1 transparent PNG in raw Base64 (per section 0.6)
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function fileUpload(fileName: string) {
  return {
    fileName,
    mimeType: "image/png",
    base64: TINY_PNG_BASE64,
  };
}

function getTodayInTz(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

type ApiResponse<T = unknown> = {
  status: number;
  headers?: Headers;
  body: { message?: string; data?: T; errors?: Array<{ field: string; message: string }> };
};

async function request<T = unknown>(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(opts.headers ?? {}),
  };
  if (opts.token) {
    headers["Authorization"] = `Bearer ${opts.token}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });

  const text = await res.text();
  let parsed: ApiResponse<T>["body"] = {};
  try {
    parsed = text ? (JSON.parse(text) as ApiResponse<T>["body"]) : {};
  } catch {
    parsed = { message: text };
  }

  return { status: res.status, headers: res.headers, body: parsed };
}

let passed = 0;
let failed = 0;

async function check<T = unknown>(
  label: string,
  expectedStatuses: number | number[],
  fn: () => Promise<ApiResponse<T>>,
  assertData?: (data: T) => void
): Promise<T> {
  const allowed = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
  try {
    const res = await fn();
    if (!allowed.includes(res.status)) {
      failed++;
      console.error(
        `FAIL [HTTP ${res.status}] ${label} (expected ${allowed.join("/")}) -> ${JSON.stringify(res.body)}`
      );
      throw new Error(`Step failed: ${label}`);
    }
    if (assertData) {
      assertData(res.body.data as T);
    }
    passed++;
    console.log(`PASS [HTTP ${res.status}] ${label}`);
    return res.body.data as T;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Step failed:")) {
      throw err;
    }
    failed++;
    console.error(`FAIL [ERR] ${label} -> ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

async function checkNegative(
  label: string,
  expectedStatus: number,
  fn: () => Promise<ApiResponse<unknown>>
): Promise<void> {
  try {
    const res = await fn();
    if (res.status !== expectedStatus) {
      failed++;
      console.error(
        `FAIL [HTTP ${res.status}] ${label} (expected ${expectedStatus}) -> ${JSON.stringify(res.body)}`
      );
      return;
    }
    passed++;
    console.log(`PASS [HTTP ${res.status}] ${label}`);
  } catch (err) {
    failed++;
    console.error(`FAIL [ERR] ${label} -> ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function main() {
  const ts = Date.now();
  const today = getTodayInTz();
  console.log(`Running E2E flow against ${BASE_URL} (ts=${ts}, today=${today}, TZ=${TZ})\n`);

  // ── 1. Super Admin ────────────────────────────────────────────────────────
  const saLogin = await check<{ token: string }>(
    "1.1 Super Admin login",
    200,
    () =>
      request("POST", "/api/superadmin/login", {
        body: { email: SUPERADMIN_EMAIL, password: SUPERADMIN_PASSWORD },
      }),
    (d) => {
      if (!d?.token) throw new Error("Missing token");
    }
  );
  const saToken = saLogin.token;

  const country = await check<{ id: string }>(
    "1.2 Create country",
    201,
    () =>
      request("POST", "/api/superadmin/country", {
        token: saToken,
        body: { name: `Country ${ts}`, nameAr: `دولة ${ts}` },
      })
  );

  const city = await check<{ id: string }>(
    "1.3 Create city",
    201,
    () =>
      request("POST", "/api/superadmin/city", {
        token: saToken,
        body: { name: `City ${ts}`, nameAr: `مدينة ${ts}`, countryId: country.id },
      })
  );

  const orgType = await check<{ id: string }>(
    "1.4 Create org type",
    201,
    () =>
      request("POST", "/api/superadmin/organization/type", {
        token: saToken,
        body: { name: `School ${ts}`, nameAr: `مدرسة ${ts}` },
      })
  );

  const vehicleType = await check<{ id: string }>(
    "1.5 Create active vehicle type",
    201,
    () =>
      request("POST", "/api/superadmin/vehicle/type", {
        token: saToken,
        body: {
          name: `Mini Bus ${ts}`,
          nameAr: `ميني باص ${ts}`,
          capacity: 20,
          status: "active",
        },
      })
  );

  const plan = await check<{ id: string }>(
    "1.6 Create plan",
    201,
    () =>
      request("POST", "/api/superadmin/plan", {
        token: saToken,
        body: {
          name: `Plan ${ts}`,
          nameAr: `خطة ${ts}`,
          pricePerStudent: 15,
          pricePerVehicle: 100,
          features: ["Live tracking"],
          featuresAr: ["التتبع المباشر"],
          freeStudentLimit: 1,
          freeVehicleLimit: 0,
        },
      })
  );

  const zone = await check<{ id: string }>(
    "1.7 Create zone",
    201,
    () =>
      request("POST", "/api/superadmin/zones", {
        token: saToken,
        body: {
          name: `Zone ${ts}`,
          nameAr: `منطقة ${ts}`,
          cityId: city.id,
          zoneType: "circle",
          centerOfCoverageArea: { lat: 30.0561, lng: 31.3301 },
          coverageAreaRadius: 2000,
        },
      })
  );

  await check<Array<{ id: string; name: string; nameAr: string }>>("1.7b Plan select list (v1.4 §10)", 200, () =>
    request("GET", "/api/superadmin/plan/select", { token: saToken }),
    (d) => {
      if (!Array.isArray(d) || !d.some((p) => p.id === plan.id) || d.some((p) => Object.keys(p).sort().join() !== "id,name,nameAr")) {
        throw new Error(JSON.stringify(d));
      }
    }
  );

  const orgEmail = `org-${ts}@kidsero.test`;
  const orgPassword = "OrgPassword123!";
  await checkNegative("1.7c Create organization without planId -> 400", 400, () =>
    request("POST", "/api/superadmin/organization", {
      token: saToken,
      body: {
        name: `NoPlan ${ts}`, nameAr: `بدون ${ts}`, email: `noplan-${ts}@kidsero.test`, phone: "+201000000001",
        address: "a", addressAr: "a", password: orgPassword, cityId: city.id, countryId: country.id, orgTypeId: orgType.id,
        orgCollectCash: false, status: "active",
      },
    })
  );
  const org = await check<{ id: string }>(
    "1.8 Create organization",
    201,
    () =>
      request("POST", "/api/superadmin/organization", {
        token: saToken,
        body: {
          name: `Org ${ts}`,
          nameAr: `مؤسسة ${ts}`,
          email: orgEmail,
          phone: `+2010${String(ts).slice(-8)}`,
          address: "10 Nile St",
          addressAr: "10 شارع النيل",
          password: orgPassword,
          cityId: city.id,
          countryId: country.id,
          orgTypeId: orgType.id,
          planId: plan.id,
          orgCollectCash: false,
          status: "active",
        },
      })
  );

  // ── 2. Organization Panel ─────────────────────────────────────────────────
  const orgLogin = await check<{ token: string }>(
    "2.1 Organization login",
    200,
    () =>
      request("POST", "/api/organization/login", {
        body: { email: orgEmail, password: orgPassword },
      }),
    (d) => {
      if (!d?.token) throw new Error("Missing token");
    }
  );
  const orgToken = orgLogin.token;

  const vehicle = await check<{ id: string }>(
    "2.2 Create vehicle",
    201,
    () =>
      request("POST", "/api/organization/vehicles", {
        token: orgToken,
        body: {
          busNum: `B-${String(ts).slice(-4)}`,
          plateNum: `PLT-${ts}`,
          maxSeats: 20,
          licenseImage: fileUpload("veh-license.png"),
          licenseExpiryDate: "2028-01-01",
          vehicleTypeId: vehicleType.id,
        },
      })
  );

  const driver1Phone = `+2011${String(ts).slice(-8)}`;
  const driverPassword = "DriverPassword123!";
  const driver1 = await check<{ id: string }>(
    "2.3 Create driver 1",
    201,
    () =>
      request("POST", "/api/organization/drivers", {
        token: orgToken,
        body: {
          name: `Driver ${ts}`,
          phone: driver1Phone,
          password: driverPassword,
          nationalId: `2990101${String(ts).slice(-7)}`,
          licenseExpiryDate: "2028-01-01",
          licenseImage: fileUpload("drv-license.png"),
        },
      })
  );

  const coordPhone = `+2012${String(ts).slice(-8)}`;
  const coordinator = await check<{ id: string }>(
    "2.4 Create coordinator",
    201,
    () =>
      request("POST", "/api/organization/coordinators", {
        token: orgToken,
        body: {
          name: `Coord ${ts}`,
          phone: coordPhone,
          password: driverPassword,
          nationalId: `2990102${String(ts).slice(-7)}`,
        },
      })
  );

  const pp1 = await check<{ id: string }>(
    "2.5 Create pickup point 1",
    201,
    () =>
      request("POST", "/api/organization/pickup-points", {
        token: orgToken,
        body: {
          pickupPointName: "Gate 1",
          pickupPointNameAr: "البوابة 1",
          address: "1 Main St",
          addressAr: "1 الشارع الرئيسي",
          lat: 30.0561,
          lng: 31.3301,
          zoneId: zone.id,
        },
      })
  );

  const pp2 = await check<{ id: string }>(
    "2.6 Create pickup point 2",
    201,
    () =>
      request("POST", "/api/organization/pickup-points", {
        token: orgToken,
        body: {
          pickupPointName: "Gate 2",
          pickupPointNameAr: "البوابة 2",
          address: "2 Main St",
          addressAr: "2 الشارع الرئيسي",
          lat: 30.06,
          lng: 31.335,
          zoneId: zone.id,
        },
      })
  );

  const student1 = await check<{ id: string; studentCode: string }>(
    "2.7 Create student 1",
    201,
    () =>
      request("POST", "/api/organization/students", {
        token: orgToken,
        body: {
          name: "Ahmed",
          grade: "3",
          classroom: "A",
          zoneId: zone.id,
          parentNum: "+201500000001",
        },
      })
  );

  const student2 = await check<{ id: string }>(
    "2.8 Create student 2",
    201,
    () =>
      request("POST", "/api/organization/students", {
        token: orgToken,
        body: {
          name: "Mona",
          grade: "4",
          classroom: "B",
          zoneId: zone.id,
          parentNum: "+201500000002",
        },
      })
  );

  const route = await check<{ id: string }>(
    "2.9 Create route with 2 ordered pickup points",
    201,
    () =>
      request("POST", "/api/organization/route", {
        token: orgToken,
        body: {
          routeName: `Route ${ts}`,
          routeNameAr: `الخط ${ts}`,
          pickupPoints: [
            { pickupPointId: pp1.id, order: 1 },
            { pickupPointId: pp2.id, order: 2 },
          ],
        },
      })
  );

  const trip = await check<{ id: string }>(
    "2.10 Create 'once' trip for today with students assigned to points",
    201,
    () =>
      request("POST", "/api/organization/trips", {
        token: orgToken,
        body: {
          rideName: `Morning Ride ${ts}`,
          rideNameAr: `رحلة الصباح ${ts}`,
          rideType: "morning",
          frequency: "once",
          startDate: today,
          startTime: "07:00",
          driverId: driver1.id,
          coordinatorId: coordinator.id,
          vehicleId: vehicle.id,
          routeId: route.id,
          students: [
            { studentId: student1.id, pickupPointId: pp1.id },
            { studentId: student2.id, pickupPointId: pp2.id },
          ],
        },
      })
  );

  // ── 3. Driver App Flow ────────────────────────────────────────────────────
  const drvLogin = await check<{ token: string }>(
    "3.1 Driver login",
    200,
    () =>
      request("POST", "/api/drivers/login", {
        body: { phone: driver1Phone, password: driverPassword },
      }),
    (d) => {
      if (!d?.token) throw new Error("Missing token");
    }
  );
  const drvToken = drvLogin.token;

  const driverTrips = await check<Array<{ id: string; status: string }>>(
    "3.2 Driver GET /trips",
    200,
    () => request("GET", "/api/drivers/trips", { token: drvToken }),
    (items) => {
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error("Expected at least 1 trip run");
      }
    }
  );
  const runId = driverTrips[0]!.id;

  await check<{ status: string; currentPickupPointId: string | null }>(
    "3.3 Driver POST /trip/start",
    200,
    () =>
      request("POST", "/api/drivers/trip/start", {
        token: drvToken,
        body: { tripId: runId },
      }),
    (d) => {
      if (d.status !== "inProgress" || d.currentPickupPointId !== pp1.id) {
        throw new Error(`Unexpected start response: ${JSON.stringify(d)}`);
      }
    }
  );

  await check(
    "3.4 Driver arrive stop 1",
    200,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/arrive", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp1.id },
      })
  );

  await checkNegative(
    "3.4b Morning complete before the boarding list -> 409 (v1.3 §7.1)",
    409,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/complete", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp1.id },
      })
  );
  await checkNegative(
    "3.4c Boarding with a student of another stop -> 400",
    400,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/boarding", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp1.id, studentIds: [student2.id] },
      })
  );
  await check<{ boarded: Array<{ id: string }>; absent: Array<{ id: string }> }>(
    "3.4d Boarding list for stop 1 (student 1 boarded)",
    200,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/boarding", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp1.id, studentIds: [student1.id] },
      }),
    (d) => {
      if (d.boarded.map((b) => b.id).join() !== student1.id || d.absent.length !== 0) throw new Error(JSON.stringify(d));
    }
  );

  await check(
    "3.5 Driver complete stop 1",
    200,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/complete", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp1.id },
      })
  );

  await check(
    "3.6 Driver arrive stop 2",
    200,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/arrive", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp2.id },
      })
  );

  await check<{ boarded: Array<{ id: string }>; absent: Array<{ id: string }> }>(
    "3.6b Boarding list for stop 2 (empty: student 2 absent)",
    200,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/boarding", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp2.id, studentIds: [] },
      }),
    (d) => {
      if (d.boarded.length !== 0 || d.absent.map((a) => a.id).join() !== student2.id) throw new Error(JSON.stringify(d));
    }
  );

  await check(
    "3.7 Driver complete stop 2",
    200,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/complete", {
        token: drvToken,
        body: { tripId: runId, pickupPointId: pp2.id },
      })
  );

  await check<{ status: string }>(
    "3.8 Driver POST /trip/end",
    200,
    () =>
      request("POST", "/api/drivers/trip/end", {
        token: drvToken,
        body: { tripId: runId },
      }),
    (d) => {
      if (d.status !== "finished") throw new Error("Expected finished");
    }
  );

  await check<{ items: Array<{ id: string; status: string }> }>(
    "3.9 Driver GET /trip/history",
    200,
    () => request("GET", "/api/drivers/trip/history", { token: drvToken }),
    (d) => {
      if (!d.items?.some((r) => r.id === runId && r.status === "finished")) {
        throw new Error("Finished run not found in history");
      }
    }
  );

  // ── 4. Org Alerts, Org Dashboard, Super Admin Generate Invoice ────────────
  await check<
    Array<{
      id: string;
      alertType: string;
      students: Array<{ id: string; name: string; parentNum?: string }>;
    }>
  >(
    "4.1 Org GET /trips/:id/alerts (expect 4: 2 approaching, 2 arrived, each with parentNum)",
    200,
    () => request("GET", `/api/organization/trips/${trip.id}/alerts`, { token: orgToken }),
    (alerts) => {
      if (!Array.isArray(alerts) || alerts.length !== 4) {
        throw new Error(`Expected 4 alerts, got ${alerts?.length}`);
      }
      const approachingCount = alerts.filter((a) => a.alertType === "approaching").length;
      const arrivedCount = alerts.filter((a) => a.alertType === "arrived").length;
      if (approachingCount !== 2 || arrivedCount !== 2) {
        throw new Error(
          `Expected 2 approaching & 2 arrived alerts, got ${approachingCount} approaching & ${arrivedCount} arrived`
        );
      }
      for (const a of alerts) {
        if (!Array.isArray(a.students) || a.students.length < 1) {
          throw new Error(`Alert ${a.id} has no students`);
        }
        for (const st of a.students) {
          if (typeof st.parentNum !== "string" || st.parentNum.length === 0) {
            throw new Error(`Alert ${a.id} student ${st.id} is missing parentNum`);
          }
        }
      }
    }
  );

  await check(
    "4.2 Org GET /dashboard",
    200,
    () => request("GET", "/api/organization/dashboard", { token: orgToken })
  );

  await check<{ invoiceNum: string }>(
    "4.3 Super Admin POST /organization/generate-invoice/:orgId",
    201,
    () =>
      request(
        "POST",
        `/api/superadmin/organization/generate-invoice/${org.id}?startDate=${today}&endDate=${today}`,
        { token: saToken }
      ),
    (d) => {
      if (!d?.invoiceNum) throw new Error("Missing invoiceNum");
    }
  );
  await check<{ items: Array<{ note: string | null }> } | Array<{ note: string | null }>>("4.3b Invoice with a note, read by the organization (v1.6)", 200, async () => {
    const res = await request(
      "POST",
      `/api/superadmin/organization/generate-invoice/${org.id}?startDate=${today}&endDate=${today}`,
      { token: saToken, body: { note: "Paid in two transfers." } }
    );
    if (res.status !== 201) throw new Error(JSON.stringify(res.body));
    return request("GET", "/api/organization/invoice", { token: orgToken });
  }, (d) => {
    const items = Array.isArray(d) ? d : d.items;
    if (!items.some((i) => i.note === "Paid in two transfers.") || !items.some((i) => i.note === null)) throw new Error(JSON.stringify(items));
  });
  await check<{ created: number; failed: Array<{ row: number; errors: Array<{ field: string }> }> }>("4.3c Import vehicles: one saved, one refused (v1.6)", 200, () =>
    request("POST", "/api/organization/vehicles/import", {
      token: orgToken,
      body: {
        rows: [
          { busNum: `I-${String(ts).slice(-4)}`, plateNum: `IMP-${ts}`, maxSeats: 14, licenseExpiryDate: "2028-01-01", vehicleTypeId: vehicleType.id },
          { busNum: "I-2", maxSeats: 14, licenseExpiryDate: "2028-01-01", vehicleTypeId: vehicleType.id },
        ],
      },
    }),
    (d) => {
      if (d.created !== 1 || d.failed.length !== 1 || d.failed[0]!.row !== 2 || d.failed[0]!.errors[0]!.field !== "plateNum") throw new Error(JSON.stringify(d));
    }
  );

  // ── 5. Negative Checks ────────────────────────────────────────────────────
  // Create a 2nd driver, 3rd pickup point, 2nd route, and 2nd trip for isolated negative tests
  const driver2Phone = `+2013${String(ts).slice(-8)}`;
  await check(
    "5.0a Create driver 2 for isolation check",
    201,
    () =>
      request("POST", "/api/organization/drivers", {
        token: orgToken,
        body: {
          name: `Driver2 ${ts}`,
          phone: driver2Phone,
          password: driverPassword,
          nationalId: `2990103${String(ts).slice(-7)}`,
          licenseExpiryDate: "2028-01-01",
          licenseImage: fileUpload("drv2-license.png"),
        },
      })
  );
  const drv2Login = await check<{ token: string }>(
    "5.0b Driver 2 login",
    200,
    () =>
      request("POST", "/api/drivers/login", {
        body: { phone: driver2Phone, password: driverPassword },
      })
  );

  const ppOther = await check<{ id: string }>(
    "5.0c Create pickup point on other route",
    201,
    () =>
      request("POST", "/api/organization/pickup-points", {
        token: orgToken,
        body: {
          pickupPointName: "Other Gate",
          pickupPointNameAr: "بوابة أخرى",
          address: "99 Other St",
          addressAr: "99 شارع آخر",
          lat: 30.07,
          lng: 31.34,
          zoneId: zone.id,
        },
      })
  );
  await check(
    "5.0d Create route 2",
    201,
    () =>
      request("POST", "/api/organization/route", {
        token: orgToken,
        body: {
          routeName: `Other Route ${ts}`,
          pickupPoints: [{ pickupPointId: ppOther.id, order: 1 }],
        },
      })
  );

  await checkNegative(
    "5.1 Negative: duplicate driver phone -> 409",
    409,
    () =>
      request("POST", "/api/organization/drivers", {
        token: orgToken,
        body: {
          name: "Dup Driver",
          phone: driver1Phone,
          password: driverPassword,
          nationalId: `2990104${String(ts).slice(-7)}`,
          licenseExpiryDate: "2028-01-01",
          licenseImage: fileUpload("dup-license.png"),
        },
      })
  );

  await checkNegative(
    "5.2 Negative: pickupPointId from another route -> 400",
    400,
    () =>
      request("POST", "/api/organization/trips", {
        token: orgToken,
        body: {
          rideName: "Bad Pickup Trip",
          rideType: "morning",
          frequency: "once",
          startDate: today,
          startTime: "08:00",
          driverId: driver1.id,
          vehicleId: vehicle.id,
          routeId: route.id,
          students: [{ studentId: student1.id, pickupPointId: ppOther.id }],
        },
      })
  );

  // Create & start trip 2 so we can test inProgress negative checks
  await check(
    "5.0e Create trip 2 for active negative checks",
    201,
    () =>
      request("POST", "/api/organization/trips", {
        token: orgToken,
        body: {
          rideName: `Neg Trip ${ts}`,
          rideType: "afternoon",
          frequency: "once",
          startDate: today,
          startTime: "14:00",
          driverId: driver1.id,
          vehicleId: vehicle.id,
          routeId: route.id,
          students: [{ studentId: student1.id, pickupPointId: pp1.id }],
        },
      })
  );
  const trips2 = await check<Array<{ id: string; rideName: string; status: string }>>(
    "5.0f Driver GET /trips for trip 2 runId",
    200,
    () => request("GET", "/api/drivers/trips", { token: drvToken })
  );
  // The driver list holds every status (trip 1 is finished): pick trip 2 by its name.
  const run2 = trips2.find((t) => t.rideName === `Neg Trip ${ts}` && t.status === "notStarted");
  if (!run2) throw new Error("5.0f trip 2 run not found in the driver list");
  const run2Id = run2.id;

  await checkNegative(
    "5.0g1 Afternoon start without studentIds -> 400 (v1.3 §7.2)",
    400,
    () => request("POST", "/api/drivers/trip/start", { token: drvToken, body: { tripId: run2Id } })
  );
  await checkNegative(
    "5.0g2 Afternoon start with a student who is not on the trip -> 400",
    400,
    () => request("POST", "/api/drivers/trip/start", { token: drvToken, body: { tripId: run2Id, studentIds: [student2.id] } })
  );
  await check(
    "5.0g Start trip 2 (afternoon) with student 1 on the bus",
    200,
    () => request("POST", "/api/drivers/trip/start", { token: drvToken, body: { tripId: run2Id, studentIds: [student1.id] } })
  );

  await checkNegative(
    "5.3 Negative: arrive out of order (stop 2 while stop 1 approaching) -> 409",
    409,
    () =>
      request("POST", "/api/drivers/trip/pickup-point/arrive", {
        token: drvToken,
        body: { tripId: run2Id, pickupPointId: pp2.id },
      })
  );

  await checkNegative(
    "5.4 Negative: end trip before completing stops -> 409",
    409,
    () =>
      request("POST", "/api/drivers/trip/end", {
        token: drvToken,
        body: { tripId: run2Id },
      })
  );

  await checkNegative(
    "5.5 Negative: start already inProgress trip twice -> 409",
    409,
    () =>
      request("POST", "/api/drivers/trip/start", {
        token: drvToken,
        body: { tripId: run2Id, studentIds: [student1.id] },
      })
  );

  await checkNegative(
    "5.6 Negative: another driver accessing GET /trips/:id/track -> 403",
    403,
    () =>
      request("GET", `/api/drivers/trips/${run2Id}/track`, {
        token: drv2Login.token,
      })
  );

  // ── 5B. Cross-org Isolation (2nd Organization) ────────────────────────────
  const org2Email = `org2-${ts}@kidsero.test`;
  await check<{ id: string }>(
    "5.7 Create 2nd organization (same city/country/type/plan)",
    201,
    () =>
      request("POST", "/api/superadmin/organization", {
        token: saToken,
        body: {
          name: `Org2 ${ts}`,
          nameAr: `مؤسسة2 ${ts}`,
          email: org2Email,
          phone: `+2014${String(ts).slice(-8)}`,
          address: "20 Nile St",
          addressAr: "20 شارع النيل",
          password: orgPassword,
          cityId: city.id,
          countryId: country.id,
          orgTypeId: orgType.id,
          planId: plan.id,
          orgCollectCash: false,
          status: "active",
        },
      })
  );

  const org2Login = await check<{ token: string }>(
    "5.8 Organization 2 login",
    200,
    () =>
      request("POST", "/api/organization/login", {
        body: { email: org2Email, password: orgPassword },
      }),
    (d) => {
      if (!d?.token) throw new Error("Missing token");
    }
  );
  const org2Token = org2Login.token;

  await checkNegative(
    "5.9 Cross-org isolation: GET /vehicles/:id -> 404",
    404,
    () => request("GET", `/api/organization/vehicles/${vehicle.id}`, { token: org2Token })
  );
  await checkNegative(
    "5.10 Cross-org isolation: GET /drivers/:id -> 404",
    404,
    () => request("GET", `/api/organization/drivers/${driver1.id}`, { token: org2Token })
  );
  await checkNegative(
    "5.11 Cross-org isolation: GET /students/:id -> 404",
    404,
    () => request("GET", `/api/organization/students/${student1.id}`, { token: org2Token })
  );
  await checkNegative(
    "5.12 Cross-org isolation: GET /trips/:id -> 404",
    404,
    () => request("GET", `/api/organization/trips/${trip.id}`, { token: org2Token })
  );
  await checkNegative(
    "5.13 Cross-org isolation: GET /trips/:id/track -> 404",
    404,
    () => request("GET", `/api/organization/trips/${trip.id}/track`, { token: org2Token })
  );
  await checkNegative(
    "5.14 Cross-org isolation: GET /trips/:id/alerts -> 404",
    404,
    () => request("GET", `/api/organization/trips/${trip.id}/alerts`, { token: org2Token })
  );

  await check<{ items: Array<{ id: string }> }>(
    "5.15 Cross-org isolation: GET /vehicles list excludes org 1 vehicles",
    200,
    () => request("GET", "/api/organization/vehicles", { token: org2Token }),
    (d) => {
      if (d.items?.some((v) => v.id === vehicle.id)) {
        throw new Error("Org 2 vehicles list leaked Org 1 vehicle");
      }
    }
  );

  // ── 5C. Cross-Panel & Revoked Token Checks ────────────────────────────────
  await checkNegative(
    "5.16 Cross-panel: org token on /api/superadmin/dashboard -> 403",
    403,
    () => request("GET", "/api/superadmin/dashboard", { token: orgToken })
  );

  await checkNegative(
    "5.17 Cross-panel: driver token on /api/organization/trips -> 403",
    403,
    () => request("GET", "/api/organization/trips", { token: drvToken })
  );

  await check(
    "5.18 Driver 2 POST /logout",
    200,
    () => request("POST", "/api/drivers/logout", { token: drv2Login.token })
  );

  await checkNegative(
    "5.19 Revoked driver token on GET /api/drivers/profile -> 401",
    401,
    () => request("GET", "/api/drivers/profile", { token: drv2Login.token })
  );

  // ── 6. Contract v2: global students ───────────────────────────────────────
  // NOTE: the shared login rate limiter allows 10 attempts / 15 min per IP.
  // This flow uses exactly 10 (5 logins above + 3 parent signups + 1 parent
  // login below + 1 financial login in section 9), so run it at most once
  // per 15 minutes.
  type StudentRes = {
    id: string;
    studentCode: string;
    name: string;
    parentNum: string;
    grade: string | null;
    classroom: string | null;
    zoneId: string | null;
    studentImage: string | null;
  };
  type ExistingRes = Array<{
    id: string;
    studentCode: string;
    name: string;
    currentOrganization: { id: string; name: string; nameAr: string } | null;
  }>;
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

  const s1 = await check<StudentRes>("6.0a Org 1 GET student 1", 200, () =>
    request("GET", `/api/organization/students/${student1.id}`, { token: orgToken })
  );
  const s2 = await check<StudentRes>("6.0b Org 1 GET student 2", 200, () =>
    request("GET", `/api/organization/students/${student2.id}`, { token: orgToken })
  );

  const studentN = await check<StudentRes>("6.1 Org 2 creates student Nour", 201, () =>
    request("POST", "/api/organization/students", {
      token: org2Token,
      body: { name: `Nour ${ts}`, grade: "2", classroom: "C", zoneId: zone.id, parentNum: "+201500000003" },
    })
  );

  await check<ExistingRes>("6.2 Existing search: empty search -> []", 200, () =>
    request("GET", "/api/organization/students/existing?search=", { token: orgToken }),
    (d) => {
      if (!Array.isArray(d) || d.length !== 0) throw new Error(`Expected [], got ${JSON.stringify(d)}`);
    }
  );

  await check<ExistingRes>("6.3 Existing search by name finds a student of another org", 200, () =>
    request("GET", `/api/organization/students/existing?search=${encodeURIComponent(`Nour ${ts}`)}`, { token: orgToken }),
    (d) => {
      const hit = d.find((s) => s.id === studentN.id);
      if (!hit || hit.currentOrganization?.name !== `Org2 ${ts}`) {
        throw new Error(`Nour not found with currentOrganization Org2: ${JSON.stringify(d)}`);
      }
    }
  );

  await check<ExistingRes>("6.4 Existing search never lists this org's own students (exact code)", 200, () =>
    request("GET", `/api/organization/students/existing?search=${encodeURIComponent(s1.studentCode)}`, { token: orgToken }),
    (d) => {
      if (d.some((s) => s.id === student1.id)) throw new Error("Own student listed in /existing");
    }
  );

  const zed = await check<StudentRes>("6.5a Org 1 creates student Zed", 201, () =>
    request("POST", "/api/organization/students", {
      token: orgToken,
      body: { name: `Zed ${ts}`, grade: "1", classroom: "A", zoneId: zone.id, parentNum: "+201500000004" },
    })
  );
  await check("6.5b DELETE removes Zed from org 1 only", 200, () =>
    request("DELETE", `/api/organization/students/${zed.id}`, { token: orgToken })
  );
  await checkNegative("6.5c Removed student is 404 for org 1", 404, () =>
    request("GET", `/api/organization/students/${zed.id}`, { token: orgToken })
  );
  await check<ExistingRes>("6.5d Exact-code search finds the person in no organization", 200, () =>
    request("GET", `/api/organization/students/existing?search=${encodeURIComponent(zed.studentCode)}`, { token: org2Token }),
    (d) => {
      const hit = d.find((s) => s.id === zed.id);
      if (!hit || hit.currentOrganization !== null || hit.studentCode !== zed.studentCode) {
        throw new Error(`Zed not found with currentOrganization null: ${JSON.stringify(d)}`);
      }
    }
  );
  await check<ExistingRes>("6.5e Partial code is not an exact-code match", 200, () =>
    request("GET", `/api/organization/students/existing?search=${encodeURIComponent(zed.studentCode.slice(0, -1))}`, { token: org2Token }),
    (d) => {
      if (d.some((s) => s.id === zed.id)) throw new Error("Partial studentCode matched");
    }
  );

  await checkNegative("6.6 add-existing: unknown studentId -> 404", 404, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: "00000000-0000-0000-0000-000000000000", grade: "1", classroom: "A", zoneId: zone.id },
    })
  );
  await checkNegative("6.7 add-existing: already in this org -> 409", 409, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: student1.id, grade: "1", classroom: "A", zoneId: zone.id },
    })
  );

  const city2 = await check<{ id: string }>("6.8a Create a 2nd city", 201, () =>
    request("POST", "/api/superadmin/city", {
      token: saToken,
      body: { name: `City2 ${ts}`, nameAr: `مدينة2 ${ts}`, countryId: country.id },
    })
  );
  const zoneOtherCity = await check<{ id: string }>("6.8b Create a zone in the 2nd city", 201, () =>
    request("POST", "/api/superadmin/zones", {
      token: saToken,
      body: {
        name: `Zone2 ${ts}`,
        nameAr: `منطقة2 ${ts}`,
        cityId: city2.id,
        zoneType: "circle",
        centerOfCoverageArea: { lat: 31.2, lng: 29.9 },
        coverageAreaRadius: 1000,
      },
    })
  );
  await checkNegative("6.8c add-existing: zone outside this org's city -> 400", 400, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: studentN.id, grade: "1", classroom: "A", zoneId: zoneOtherCity.id },
    })
  );

  await checkNegative("6.9 add-existing: student of another org with no linked parent -> 409 (v1.3 §6.3)", 409, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: student1.id, grade: "1", classroom: "A", zoneId: zone.id },
    })
  );

  await check<StudentRes>("6.10 add-existing: student in no org joins org 1 immediately (201), identity unchanged", 201, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: zed.id, grade: "6", classroom: "D", zoneId: zone.id },
    }),
    (d) => {
      if (d.id !== zed.id || d.studentCode !== zed.studentCode || d.name !== zed.name || d.parentNum !== zed.parentNum) {
        throw new Error(`Identity changed: ${JSON.stringify(d)}`);
      }
      if (d.grade !== "6" || d.classroom !== "D") throw new Error("Placement not applied");
    }
  );

  await checkNegative("6.11a Nour (org 2, no linked parent yet) cannot be requested -> 409", 409, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: studentN.id, grade: "3", classroom: "A", zoneId: zone.id },
    })
  );
  await check("6.11b Org 2 still has Nour (transfer happens in section 7 with parent approval)", 200, () =>
    request("GET", `/api/organization/students/${studentN.id}`, { token: org2Token })
  );

  await checkNegative("6.12a Isolation: org 2 PUT org 1 student -> 404", 404, () =>
    request("PUT", `/api/organization/students/${student1.id}`, { token: org2Token, body: { name: "Hacked" } })
  );
  await checkNegative("6.12b Isolation: org 2 DELETE org 1 student -> 404", 404, () =>
    request("DELETE", `/api/organization/students/${student1.id}`, { token: org2Token })
  );
  await check<{ items: Array<{ id: string }> }>("6.12c Isolation: org 2 list excludes org 1 students", 200, () =>
    request("GET", "/api/organization/students?limit=100", { token: org2Token }),
    (d) => {
      // student1, student2 and zed are in org 1; Nour was created by org 2 and must be listed.
      if (d.items.some((s) => [student1.id, student2.id, zed.id].includes(s.id))) {
        throw new Error("Org 2 list leaked org 1 students");
      }
      if (!d.items.some((s) => s.id === studentN.id)) throw new Error("Org 2 list is missing its own student Nour");
    }
  );

  // Trip 2 is an afternoon trip: no boarding list; arrived-home rules (v1.3 §7.2)
  await checkNegative("6.13a Boarding on an afternoon trip -> 409", 409, () =>
    request("POST", "/api/drivers/trip/pickup-point/boarding", {
      token: drvToken,
      body: { tripId: run2Id, pickupPointId: pp1.id, studentIds: [] },
    })
  );
  await check<{ arrivedHome: Array<{ id: string; markedAt: string }> }>("6.13b Student 1 arrived home", 200, () =>
    request("POST", "/api/drivers/trip/students/arrived-home", {
      token: drvToken,
      body: { tripId: run2Id, studentIds: [student1.id] },
    }),
    (d) => {
      if (d.arrivedHome.length !== 1 || d.arrivedHome[0]!.id !== student1.id) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("6.13c Arrived home again (no longer toBeDropped) -> 409", 409, () =>
    request("POST", "/api/drivers/trip/students/arrived-home", {
      token: drvToken,
      body: { tripId: run2Id, studentIds: [student1.id] },
    })
  );

  // Finish trip 2 (before any parent exists, so it creates no parent notifications)
  for (const [label, path, ppId] of [
    ["arrive stop 1", "/api/drivers/trip/pickup-point/arrive", pp1.id],
    ["complete stop 1", "/api/drivers/trip/pickup-point/complete", pp1.id],
    ["arrive stop 2", "/api/drivers/trip/pickup-point/arrive", pp2.id],
    ["complete stop 2", "/api/drivers/trip/pickup-point/complete", pp2.id],
  ] as const) {
    await check(`6.13 Trip 2 ${label}`, 200, () =>
      request("POST", path, { token: drvToken, body: { tripId: run2Id, pickupPointId: ppId } })
    );
  }
  await check("6.13 Trip 2 end", 200, () =>
    request("POST", "/api/drivers/trip/end", { token: drvToken, body: { tripId: run2Id } })
  );

  // Delete-from-org 409 and transfer cleanup, using a notStarted trip tomorrow
  const trip4 = await check<{ id: string }>("6.14a Create trip 4 (tomorrow) with student 2", 201, () =>
    request("POST", "/api/organization/trips", {
      token: orgToken,
      body: {
        rideName: `Tomorrow ${ts}`,
        rideType: "morning",
        frequency: "once",
        startDate: tomorrow,
        startTime: "07:30",
        driverId: driver1.id,
        vehicleId: vehicle.id,
        routeId: route.id,
        students: [{ studentId: student2.id, pickupPointId: pp2.id }],
      },
    })
  );
  await checkNegative("6.14b DELETE student on an active trip of this org -> 409", 409, () =>
    request("DELETE", `/api/organization/students/${student2.id}`, { token: orgToken })
  );
  await checkNegative("6.14c Org 2 requests student 2 (no linked parent) -> 409", 409, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: student2.id, grade: "4", classroom: "B", zoneId: zone.id },
    })
  );
  await check<{ students: Array<{ id: string }> }>("6.14d Student 2 did not move: still on trip 4", 200, () =>
    request("GET", `/api/organization/trips/${trip4.id}`, { token: orgToken }),
    (d) => {
      if (!d.students.some((s) => s.id === student2.id)) throw new Error("Student 2 left trip 4");
    }
  );

  // ── 7. Contract v2: parent app ────────────────────────────────────────────
  type BrandRes = { id: string; name: string; nameAr: string; logo: string | null };
  const isOrgBrand = (o: BrandRes | null | undefined) => o?.id === org.id && o.name === `Org ${ts}` && Boolean(o.logo?.startsWith("http"));
  type ParentChildRes = Array<{
    id: string;
    studentCode: string;
    grade: string | null;
    organizationName: string | null;
    organizationNameAr: string | null;
    organization: BrandRes | null;
    pickupPointId: string | null;
  }>;
  type NotificationPage = {
    items: Array<{ studentId: string; alertType: string; pickupPointId: string; tripId: string; order: number }>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
  const parentAPhone = `+2016${String(ts).slice(-8)}`;
  const parentBPhone = `+2017${String(ts).slice(-8)}`;
  const parentPassword = "ParentPass1";

  // 7.1 (signup with an unknown code -> 400) moved to the unit tests: its login
  // limiter slot is used by the financial department login in section 9.

  const parentA = await check<{ token: string; user: { id: string; name: string; phone: string; image: string | null } }>(
    "7.2 Parent A signup (no children)",
    201,
    () =>
      request("POST", "/api/parents/signup", {
        body: { name: "Parent A", phone: parentAPhone, password: parentPassword },
      }),
    (d) => {
      if (!d.token || d.user.phone !== parentAPhone || d.user.image !== null) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("7.3 Parent signup with a taken phone -> 409", 409, () =>
    request("POST", "/api/parents/signup", {
      body: { name: "Dup", phone: parentAPhone, password: parentPassword },
    })
  );
  const parentB = await check<{ token: string; user: { id: string } }>(
    "7.4 Parent B signup",
    201,
    () =>
      request("POST", "/api/parents/signup", {
        body: { name: "Parent B", phone: parentBPhone, password: parentPassword },
      })
  );
  const parentALogin = await check<{ token: string; user: { id: string } }>("7.5 Parent A login", 200, () =>
    request("POST", "/api/parents/login", { body: { phone: parentAPhone, password: parentPassword } })
  );
  const pA = parentALogin.token;
  const pB = parentB.token;
  if (parentALogin.user.id !== parentA.user.id) throw new Error("Login returned another parent");

  const childBody = (...codes: string[]) => ({
    students: codes.map((studentCode) => ({ studentCode, studentImage: fileUpload(`${studentCode}.png`) })),
  });
  await check<ParentChildRes>("7.5b Parent A links student 1 + Nour with photos", 200, () =>
    request("POST", "/api/parents/children", { token: pA, body: childBody(s1.studentCode, studentN.studentCode) })
  );
  await check<ParentChildRes>("7.5c Parent B links student 1 (same student, 2nd parent)", 200, () =>
    request("POST", "/api/parents/children", { token: pB, body: childBody(s1.studentCode) })
  );
  await checkNegative("7.5d POST /children without a photo -> 400", 400, () =>
    request("POST", "/api/parents/children", { token: pB, body: { students: [{ studentCode: zed.studentCode }] } })
  );

  await check("7.5e Organization uploads its logo", 200, () =>
    request("PUT", "/api/organization/profile", { token: orgToken, body: { logo: fileUpload("org-logo.png") } })
  );
  await check<{ organization: BrandRes }>("7.5f Driver profile has the organization logo", 200, () =>
    request("GET", "/api/drivers/profile", { token: drvToken }),
    (d) => {
      if (!isOrgBrand(d.organization)) throw new Error(JSON.stringify(d));
    }
  );
  await check<{ children: Array<{ id: string; organization: BrandRes | null }> }>("7.5g Parent home has the child's organization logo", 200, () =>
    request("GET", "/api/parents/home", { token: pA }),
    (d) => {
      if (!isOrgBrand(d.children.find((c) => c.id === student1.id)?.organization)) throw new Error(JSON.stringify(d));
    }
  );
  await check<ParentChildRes>("7.6 Parent A GET /children", 200, () => request("GET", "/api/parents/children", { token: pA }), (d) => {
    if (d.length !== 2) throw new Error(`Expected 2 children, got ${d.length}`);
    const c1 = d.find((c) => c.id === student1.id);
    if (!c1 || c1.organizationName !== `Org ${ts}` || !isOrgBrand(c1.organization) || c1.grade !== s1.grade) throw new Error(JSON.stringify(d));
  });
  await checkNegative("7.7a POST /children with a code already linked -> 409", 409, () =>
    request("POST", "/api/parents/children", { token: pB, body: childBody(s1.studentCode) })
  );
  await checkNegative("7.7b POST /children with an unknown code -> 400", 400, () =>
    request("POST", "/api/parents/children", { token: pB, body: childBody("STU-NOPE") })
  );
  await check<ParentChildRes>("7.7c Parent B links Zed", 200, () =>
    request("POST", "/api/parents/children", { token: pB, body: childBody(zed.studentCode) }),
    (d) => {
      if (d.length !== 2) throw new Error(`Expected 2 children, got ${d.length}`);
    }
  );
  await check("7.7d Parent B unlinks Zed", 200, () =>
    request("DELETE", `/api/parents/children/${zed.id}`, { token: pB })
  );
  await checkNegative("7.7e Unlink a child that is not linked -> 404", 404, () =>
    request("DELETE", `/api/parents/children/${zed.id}`, { token: pB })
  );

  // ── 7T. Contract v1.3 §6.3 / §9.7: transfers with parent approval ─────────
  type TransferRes = {
    id: string;
    status: string;
    student: { id: string; studentCode: string };
    fromOrganization: { id: string; name: string } | null;
    toOrganization: { id: string; name: string };
    grade: string;
    decidedAt: string | null;
  };
  const transferN = await check<TransferRes>("7.7f Org 1 add-existing Nour (org 2, parent A linked) -> 201 transfer request", 201, async () => {
    const res = await request<TransferRes>("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: studentN.id, grade: "3", classroom: "A", zoneId: zone.id },
    });
    if (res.status === 201 && res.body.message !== "Transfer request sent to the parent") {
      throw new Error(`Unexpected message: ${res.body.message}`);
    }
    return res;
  }, (d) => {
    if (d.status !== "pending" || d.student.id !== studentN.id || d.toOrganization.name !== `Org ${ts}` || d.fromOrganization?.name !== `Org2 ${ts}`) {
      throw new Error(JSON.stringify(d));
    }
  });
  await checkNegative("7.7g A second request while one is pending -> 409", 409, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: studentN.id, grade: "3", classroom: "A", zoneId: zone.id },
    })
  );
  await check<{ items: TransferRes[] }>("7.7h Org 1 GET /student-transfers?status=pending lists it", 200, () =>
    request("GET", "/api/organization/student-transfers?status=pending", { token: orgToken }),
    (d) => {
      if (!d.items.some((t) => t.id === transferN.id)) throw new Error("Request missing");
    }
  );
  await check<{ items: TransferRes[] }>("7.7i Org 2 does not see requests TO org 1", 200, () =>
    request("GET", "/api/organization/student-transfers", { token: org2Token }),
    (d) => {
      if (d.items.some((t) => t.id === transferN.id)) throw new Error("Leaked to org 2");
    }
  );
  await check<TransferRes[]>("7.7j Parent A GET /transfer-requests lists it; parent B (not linked to Nour) does not", 200, async () => {
    const b = await request<TransferRes[]>("GET", "/api/parents/transfer-requests", { token: pB });
    if (b.body.data?.some((t) => t.id === transferN.id)) throw new Error("Parent B sees Nour's request");
    return request<TransferRes[]>("GET", "/api/parents/transfer-requests", { token: pA });
  }, (d) => {
    if (!d.some((t) => t.id === transferN.id)) throw new Error("Parent A does not see the request");
  });
  await checkNegative("7.7k Parent B accepts Nour's request -> 404", 404, () =>
    request("POST", `/api/parents/transfer-requests/${transferN.id}/accept`, { token: pB })
  );
  await check<{ items: Array<{ alertType: string; referenceId: string | null; tripId: string | null; pickupPointId: string | null; order: number | null }> }>(
    "7.7l Parent A has a transferRequest notification (referenceId = request id, trip fields null)",
    200,
    () => request("GET", `/api/parents/notifications?studentId=${studentN.id}`, { token: pA }),
    (d) => {
      const n = d.items.find((x) => x.alertType === "transferRequest");
      if (!n || n.referenceId !== transferN.id || n.tripId !== null || n.pickupPointId !== null || n.order !== null) {
        throw new Error(JSON.stringify(d.items));
      }
    }
  );
  await check<TransferRes>("7.7m Parent A accepts -> student moves to org 1", 200, () =>
    request("POST", `/api/parents/transfer-requests/${transferN.id}/accept`, { token: pA }),
    (d) => {
      if (d.status !== "accepted" || !d.decidedAt) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("7.7n Accept again -> 409", 409, () =>
    request("POST", `/api/parents/transfer-requests/${transferN.id}/accept`, { token: pA })
  );
  await checkNegative("7.7o Org 2 lost Nour -> GET 404", 404, () =>
    request("GET", `/api/organization/students/${studentN.id}`, { token: org2Token })
  );
  await check<StudentRes>("7.7p Org 1 has Nour with the request placement, identity unchanged", 200, () =>
    request("GET", `/api/organization/students/${studentN.id}`, { token: orgToken }),
    (d) => {
      if (d.grade !== "3" || d.classroom !== "A" || d.studentCode !== studentN.studentCode || d.name !== studentN.name) {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  const transferS1 = await check<TransferRes>("7.7q Org 2 requests student 1 (parents A and B)", 201, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: student1.id, grade: "9", classroom: "Z", zoneId: zone.id },
    })
  );
  await check("7.7r Org 2 cancels its pending request", 200, () =>
    request("DELETE", `/api/organization/student-transfers/${transferS1.id}`, { token: org2Token })
  );
  await checkNegative("7.7s Cancel again -> 409", 409, () =>
    request("DELETE", `/api/organization/student-transfers/${transferS1.id}`, { token: org2Token })
  );
  await checkNegative("7.7t Org 1 cannot cancel org 2's request -> 404", 404, () =>
    request("DELETE", `/api/organization/student-transfers/${transferS1.id}`, { token: orgToken })
  );
  const transferS1b = await check<TransferRes>("7.7u Org 2 requests student 1 again", 201, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: student1.id, grade: "9", classroom: "Z", zoneId: zone.id },
    })
  );
  await check<TransferRes>("7.7v Parent B rejects", 200, () =>
    request("POST", `/api/parents/transfer-requests/${transferS1b.id}/reject`, { token: pB }),
    (d) => {
      if (d.status !== "rejected") throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("7.7w Parent A accepts after B's decision -> 409 (first decision stands)", 409, () =>
    request("POST", `/api/parents/transfer-requests/${transferS1b.id}/accept`, { token: pA })
  );
  await check("7.7x Student 1 stays in org 1", 200, () =>
    request("GET", `/api/organization/students/${student1.id}`, { token: orgToken })
  );

  // Trip 3: 3 stops. Nour -> stop 1, student 2 (no parent) -> stop 2, student 1 -> stop 3
  const pp3 = await check<{ id: string }>("7.8a Create pickup point 3", 201, () =>
    request("POST", "/api/organization/pickup-points", {
      token: orgToken,
      body: {
        pickupPointName: "Gate 3",
        pickupPointNameAr: "البوابة 3",
        address: "3 Main St",
        addressAr: "3 الشارع الرئيسي",
        lat: 30.065,
        lng: 31.338,
        zoneId: zone.id,
      },
    })
  );
  const route3 = await check<{ id: string }>("7.8b Create route with 3 stops", 201, () =>
    request("POST", "/api/organization/route", {
      token: orgToken,
      body: {
        routeName: `Route3 ${ts}`,
        pickupPoints: [
          { pickupPointId: pp1.id, order: 1 },
          { pickupPointId: pp2.id, order: 2 },
          { pickupPointId: pp3.id, order: 3 },
        ],
      },
    })
  );
  const trip3Name = `Parent Ride ${ts}`;
  const trip3 = await check<{ id: string }>("7.8c Create trip 3 for today", 201, () =>
    request("POST", "/api/organization/trips", {
      token: orgToken,
      body: {
        rideName: trip3Name,
        rideNameAr: `رحلة ${ts}`,
        rideType: "morning",
        frequency: "once",
        startDate: today,
        startTime: "09:00",
        driverId: driver1.id,
        vehicleId: vehicle.id,
        routeId: route3.id,
        students: [
          { studentId: studentN.id, pickupPointId: pp1.id },
          { studentId: student2.id, pickupPointId: pp2.id },
          { studentId: student1.id, pickupPointId: pp3.id },
        ],
      },
    })
  );
  const drvTrips3 = await check<Array<{ id: string; rideName: string }>>("7.9 Driver GET /trips (trip 3 run id)", 200, () =>
    request("GET", "/api/drivers/trips", { token: drvToken })
  );
  const run3Id = drvTrips3.find((t) => t.rideName === trip3Name)?.id;
  if (!run3Id) throw new Error("Trip 3 run not found in driver trips");

  type HomeRes = {
    children: Array<{
      id: string;
      trips: Array<{
        id: string;
        status: string;
        studentPickupPointId: string | null;
        currentPickupPointId: string | null;
        pickupPoints: Array<{ id: string; order: number; status: string; isStudentStop: boolean }>;
      } & Record<string, unknown>>;
    }>;
  };
  const homeKeys = [
    "id", "rideName", "rideNameAr", "rideType", "date", "startTime", "status", "attendanceStatus",
    "studentPickupPointId", "currentPickupPointId", "pickupPoints",
  ];
  await check<HomeRes>("7.10 Parent A GET /home before start: route stops all pending", 200, () =>
    request("GET", "/api/parents/home", { token: pA }),
    (d) => {
      const child = d.children.find((c) => c.id === student1.id);
      const t = child?.trips.find((x) => x.id === run3Id);
      if (!t) throw new Error("Trip 3 run missing from home");
      if (JSON.stringify(Object.keys(t)) !== JSON.stringify(homeKeys)) throw new Error(`Keys: ${Object.keys(t)}`);
      if (t.status !== "notStarted" || t.currentPickupPointId !== null || t.studentPickupPointId !== pp3.id) {
        throw new Error(JSON.stringify(t));
      }
      if (t.pickupPoints.map((p) => `${p.order}:${p.status}:${p.isStudentStop}`).join(",") !== "1:pending:false,2:pending:false,3:pending:true") {
        throw new Error(JSON.stringify(t.pickupPoints));
      }
    }
  );

  const drive = (path: string, body: Record<string, unknown>) => () => request("POST", path, { token: drvToken, body });
  await check("7.11 Driver starts trip 3", 200, drive("/api/drivers/trip/start", { tripId: run3Id }));
  await check("7.12 Arrive stop 1", 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp1.id }));
  await checkNegative("7.13 Retry arrive stop 1 -> 409 (no duplicate notifications)", 409, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp1.id }));
  await checkNegative("7.13b Complete stop 1 before the boarding list -> 409", 409, drive("/api/drivers/trip/pickup-point/complete", { tripId: run3Id, pickupPointId: pp1.id }));
  await check("7.13c Boarding stop 1 (Nour)", 200, drive("/api/drivers/trip/pickup-point/boarding", { tripId: run3Id, pickupPointId: pp1.id, studentIds: [studentN.id] }));
  await check("7.14 Complete stop 1", 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run3Id, pickupPointId: pp1.id }));
  await check("7.15 Arrive stop 2", 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp2.id }));

  await check<HomeRes>("7.16 Parent A GET /home mid-trip uses the run snapshot", 200, () =>
    request("GET", "/api/parents/home", { token: pA }),
    (d) => {
      const t = d.children.find((c) => c.id === student1.id)?.trips.find((x) => x.id === run3Id);
      if (!t || t.status !== "inProgress" || t.currentPickupPointId !== pp2.id) throw new Error(JSON.stringify(t));
      if (t.pickupPoints.map((p) => p.status).join(",") !== "completed,arrived,pending") throw new Error(JSON.stringify(t.pickupPoints));
    }
  );

  await check("7.16b Boarding stop 2 (student 2)", 200, drive("/api/drivers/trip/pickup-point/boarding", { tripId: run3Id, pickupPointId: pp2.id, studentIds: [student2.id] }));
  await check("7.17 Complete stop 2", 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run3Id, pickupPointId: pp2.id }));
  await check("7.18 Arrive stop 3", 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp3.id }));
  await check("7.18b Boarding stop 3 (student 1)", 200, drive("/api/drivers/trip/pickup-point/boarding", { tripId: run3Id, pickupPointId: pp3.id, studentIds: [student1.id] }));
  await check<HomeRes>("7.18c Parent A home: attendanceStatus boarded on trip 3", 200, () =>
    request("GET", "/api/parents/home", { token: pA }),
    (d) => {
      const t = d.children.find((c) => c.id === student1.id)?.trips.find((x) => x.id === run3Id);
      if (!t || t.attendanceStatus !== "boarded") throw new Error(JSON.stringify(t));
    }
  );
  await check("7.19 Complete stop 3", 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run3Id, pickupPointId: pp3.id }));
  await check("7.20 End trip 3", 200, drive("/api/drivers/trip/end", { tripId: run3Id }));
  await check<Array<{ tripId: string; status: string; rideType: string }>>(
    "7.20b Parent A GET /attendance: one row per trip today (trip 1 boarded, trip 2 arrivedHome, trip 3 boarded)",
    200,
    () => request("GET", `/api/parents/attendance?studentId=${student1.id}&date=${today}`, { token: pA }),
    (d) => {
      const got = new Map(d.map((r) => [r.tripId, r.status]));
      if (d.length !== 3 || got.get(runId) !== "boarded" || got.get(run2Id) !== "arrivedHome" || got.get(run3Id) !== "boarded") {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await checkNegative("7.20c Parent B GET /attendance for Nour (not linked) -> 404", 404, () =>
    request("GET", `/api/parents/attendance?studentId=${studentN.id}&date=${today}`, { token: pB })
  );

  const summarize = (page: NotificationPage) =>
    page.items
      .filter((n) => n.tripId === run3Id)
      .map((n) => `${n.studentId === student1.id ? "S1" : n.studentId === studentN.id ? "N" : n.studentId}|${n.alertType}|${n.pickupPointId === pp1.id ? "P1" : n.pickupPointId === pp2.id ? "P2" : "P3"}`)
      .sort();
  const expectedA = [
    // Nour (stop 1): driverComing at start, arrived at stop 1, stopUpdated on every other check
    "N|driverComing|P1", "N|arrived|P1", "N|stopUpdated|P2", "N|stopUpdated|P2", "N|stopUpdated|P3", "N|stopUpdated|P3",
    // student 1 (stop 3): stopUpdated at stop 1, driverComing at stop 2 (previous stop), arrived at stop 3
    "S1|stopUpdated|P1", "S1|stopUpdated|P1", "S1|driverComing|P2", "S1|stopUpdated|P2", "S1|arrived|P3",
  ].sort();
  const expectedB = ["S1|stopUpdated|P1", "S1|stopUpdated|P1", "S1|driverComing|P2", "S1|stopUpdated|P2", "S1|arrived|P3"].sort();

  await check<NotificationPage>("7.21 Parent A notifications follow the rules (both children)", 200, () =>
    request("GET", "/api/parents/notifications?limit=100", { token: pA }),
    (d) => {
      const got = summarize(d);
      if (JSON.stringify(got) !== JSON.stringify(expectedA)) throw new Error(`Got ${JSON.stringify(got)}`);
      if (d.items.some((n) => n.studentId === student2.id)) throw new Error("Notified for a student not linked to A");
    }
  );
  await check<NotificationPage>("7.22 Parent B gets only student 1's notifications", 200, () =>
    request("GET", "/api/parents/notifications?limit=100", { token: pB }),
    (d) => {
      const got = summarize(d);
      if (JSON.stringify(got) !== JSON.stringify(expectedB)) throw new Error(`Got ${JSON.stringify(got)}`);
    }
  );
  await check<NotificationPage>("7.23 Pagination and studentId filter", 200, () =>
    request("GET", `/api/parents/notifications?studentId=${studentN.id}&limit=4&page=1`, { token: pA }),
    (d) => {
      // Nour: 6 trip 3 notifications + the transferRequest of step 7.7f (it carries her studentId).
      if (d.items.length !== 4 || d.pagination.total !== 7 || d.pagination.totalPages !== 2) throw new Error(JSON.stringify(d.pagination));
      if (d.items.some((n) => n.studentId !== studentN.id)) throw new Error("Filter leaked other children");
    }
  );
  await check<NotificationPage>("7.23b studentId filter page 2: the remaining 3", 200, () =>
    request("GET", `/api/parents/notifications?studentId=${studentN.id}&limit=4&page=2`, { token: pA }),
    (d) => {
      if (d.items.length !== 3 || d.items.some((n) => n.studentId !== studentN.id)) throw new Error(JSON.stringify(d.pagination));
    }
  );
  await check<NotificationPage>("7.23c Nour has exactly one transferRequest notification", 200, () =>
    request("GET", `/api/parents/notifications?studentId=${studentN.id}&limit=100`, { token: pA }),
    (d) => {
      if (d.items.filter((n) => n.alertType === "transferRequest").length !== 1) throw new Error("expected one transferRequest");
    }
  );
  await checkNegative("7.24a Parent B cannot read Nour's notifications (not linked) -> 404", 404, () =>
    request("GET", `/api/parents/notifications?studentId=${studentN.id}`, { token: pB })
  );
  await checkNegative("7.24b studentId of an unlinked student -> 404", 404, () =>
    request("GET", `/api/parents/notifications?studentId=${student2.id}`, { token: pA })
  );

  await checkNegative("7.25a Parent token on /api/drivers/profile -> 403", 403, () => request("GET", "/api/drivers/profile", { token: pA }));
  await checkNegative("7.25b Parent token on /api/organization/students -> 403", 403, () => request("GET", "/api/organization/students", { token: pA }));
  await checkNegative("7.25c Parent token on /api/superadmin/dashboard -> 403", 403, () => request("GET", "/api/superadmin/dashboard", { token: pA }));
  await checkNegative("7.25d Org token on /api/parents/home -> 403", 403, () => request("GET", "/api/parents/home", { token: orgToken }));
  await checkNegative("7.25e Driver token on /api/parents/children -> 403", 403, () => request("GET", "/api/parents/children", { token: drvToken }));

  await checkNegative("7.26a PUT /profile with another parent's phone -> 409", 409, () =>
    request("PUT", "/api/parents/profile", { token: pA, body: { phone: parentBPhone } })
  );
  await check<Record<string, unknown>>("7.26a PUT /profile alternativePhone (v1.6)", 200, () =>
    request("PUT", "/api/parents/profile", { token: pA, body: { alternativePhone: "+201999999999" } }),
    (d) => {
      if (d.alternativePhone !== "+201999999999") throw new Error(JSON.stringify(d));
    }
  );
  await check<Record<string, unknown>>("7.26b PUT /profile name + image + password (password never returned)", 200, () =>
    request("PUT", "/api/parents/profile", {
      token: pA,
      body: { name: "Parent A2", password: "NewPass99", image: fileUpload("parent.png") },
    }),
    (d) => {
      if (d.name !== "Parent A2" || typeof d.image !== "string" || "password" in d) throw new Error(JSON.stringify(d));
    }
  );


  await check("7.28a Org 1 removes Nour (only finished trips) from the org", 200, () =>
    request("DELETE", `/api/organization/students/${studentN.id}`, { token: orgToken })
  );
  await check<ParentChildRes>("7.28b The person stays: parent still sees Nour with no organization", 200, () =>
    request("GET", "/api/parents/children", { token: pA }),
    (d) => {
      const n = d.find((c) => c.id === studentN.id);
      if (!n || n.studentCode !== studentN.studentCode || n.organizationName !== null || n.grade !== null || n.pickupPointId !== null) {
        throw new Error(JSON.stringify(n));
      }
    }
  );
  await check<HomeRes>("7.28c Home shows no trips for a child in no organization", 200, () =>
    request("GET", "/api/parents/home", { token: pA }),
    (d) => {
      const n = d.children.find((c) => c.id === studentN.id);
      if (!n || n.trips.length !== 0) throw new Error(JSON.stringify(n));
    }
  );
  void trip3;

  // ── 8. Contract v1.3 Phase 1: parent plans, subscriptions, payments ─────────
  // No new login/signup here: the shared login limiter allows 10 per 15 minutes
  // and steps 1–7 already use all 10. Reuses saToken and Parent A (pA).
  type ParentPlanRes = {
    id: string;
    name: string;
    nameAr: string;
    price: number;
    durationDays: number;
    includesFinancial: boolean;
    includesTracking: boolean;
    status?: string;
  };
  type SubscriptionRes = { id: string; parentPlanId: string; price: number; status: string; startDate: string; endDate: string; planName: string };
  type SubscribeRes = { paymentId: string; status: string; amount: number; paymentMethod: { id: string; name: string; type: string }; receipt: string | null; subscription: null };
  const planBody = {
    name: `Pro ${ts}`,
    nameAr: `برو ${ts}`,
    description: "Wallet, purchase control, and live bus tracking",
    descriptionAr: "المحفظة والتحكم في المشتريات وتتبع الحافلة",
    price: 100.5,
    durationDays: 30,
    includesFinancial: true,
    includesTracking: true,
    status: "active",
  };
  const proPlan = await check<ParentPlanRes>("8.1 SA creates parent plan Pro", 201, () =>
    request("POST", "/api/superadmin/parent-plans", { token: saToken, body: planBody }),
    (d) => {
      if (d.price !== 100.5 || d.durationDays !== 30 || d.status !== "active" || !d.id) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.2a Parent plan price 0 -> 400", 400, () =>
    request("POST", "/api/superadmin/parent-plans", { token: saToken, body: { ...planBody, price: 0 } })
  );
  await checkNegative("8.2b Parent plan price with 3 decimals -> 400", 400, () =>
    request("POST", "/api/superadmin/parent-plans", { token: saToken, body: { ...planBody, price: 10.555 } })
  );
  await checkNegative("8.2c Parent plan durationDays 0 -> 400", 400, () =>
    request("POST", "/api/superadmin/parent-plans", { token: saToken, body: { ...planBody, durationDays: 0 } })
  );
  const hiddenPlan = await check<ParentPlanRes>("8.3 SA creates an inactive plan", 201, () =>
    request("POST", "/api/superadmin/parent-plans", { token: saToken, body: { ...planBody, name: `Hidden ${ts}`, status: "inActive" } })
  );
  await check<{ items: ParentPlanRes[] }>("8.4 SA lists inactive plans (status filter + search)", 200, () =>
    request("GET", `/api/superadmin/parent-plans?status=inActive&search=${encodeURIComponent(`Hidden ${ts}`)}`, { token: saToken }),
    (d) => {
      if (d.items.length !== 1 || d.items[0]!.id !== hiddenPlan.id) throw new Error(JSON.stringify(d));
    }
  );
  await check<ParentPlanRes[]>("8.5 Parent sees active plans only, without status", 200, () =>
    request("GET", "/api/parents/parent-plans", { token: pA }),
    (d) => {
      if (!d.some((p) => p.id === proPlan.id) || d.some((p) => p.id === hiddenPlan.id) || d.some((p) => "status" in p)) {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await check<null>("8.6 Parent A has no subscription yet -> data null", 200, () =>
    request("GET", "/api/parents/subscription", { token: pA }),
    (d) => {
      if (d !== null) throw new Error(JSON.stringify(d));
    }
  );
  // Wallet charges (§9.2) are claimed by paymentReference: a development server uses the trusting
  // verifier (any unused reference); against a production server set E2E_VERIFIED_PAYMENTS=true to skip them.
  const paymobOn = process.env.E2E_VERIFIED_PAYMENTS === "true";
  // v1.4 §11: a manual payment method (bank transfer), paid with a receipt and approved by the super admin.
  const manualMethod = await check<{ id: string; type: string; isDefault: boolean; hasSecretKey: boolean }>(
    "8.7 SA creates a manual payment method",
    201,
    () =>
      request("POST", "/api/superadmin/payment-methods", {
        token: saToken,
        body: { name: `Bank ${ts}`, nameAr: `بنك ${ts}`, type: "manual", isActive: true, logo: fileUpload("bank.png") },
      }),
    (d) => {
      if (d.type !== "manual" || d.isDefault !== false || d.hasSecretKey !== false) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.7b Manual method with a gateway key -> 400", 400, () =>
    request("POST", "/api/superadmin/payment-methods", {
      token: saToken,
      body: { name: "x", nameAr: "x", type: "manual", isActive: true, publicKey: "pk" },
    })
  );
  await check<Array<{ id: string }>>("8.8 Parent sees the active payment methods (no secrets)", 200, () =>
    request("GET", "/api/parents/payment-methods", { token: pA }),
    (d) => {
      const text = JSON.stringify(d);
      if (!d.some((m) => m.id === manualMethod.id) || /secret|hmac|callbackUrl/i.test(text)) throw new Error(text);
    }
  );
  await checkNegative("8.9 Subscribe to an inactive plan -> 404", 404, () =>
    request("POST", "/api/parents/subscribe", {
      token: pA,
      body: { parentPlanId: hiddenPlan.id, paymentMethodId: manualMethod.id, receipt: fileUpload("receipt.png") },
    })
  );
  await checkNegative("8.10 Manual subscribe without a receipt -> 400", 400, () =>
    request("POST", "/api/parents/subscribe", { token: pA, body: { parentPlanId: proPlan.id, paymentMethodId: manualMethod.id } })
  );
  await checkNegative("8.11 POST /payments for a subscription -> 400 (use /subscribe)", 400, () =>
    request("POST", "/api/parents/payments", { token: pA, body: { purpose: "subscription", parentPlanId: proPlan.id } })
  );
  await checkNegative("8.12 Wallet payment without a financial plan -> 403", 403, () =>
    request("POST", "/api/parents/payments", { token: pA, body: { purpose: "wallet", studentId: s1.id, amount: 50 } })
  );
  const pending = await check<SubscribeRes>("8.13 Parent A subscribes with the manual method + receipt -> pending", 201, () =>
    request("POST", "/api/parents/subscribe", {
      token: pA,
      body: { parentPlanId: proPlan.id, paymentMethodId: manualMethod.id, receipt: fileUpload("receipt.png") },
    }),
    (d) => {
      if (d.status !== "pending" || d.amount !== 100.5 || d.subscription !== null || !d.receipt || d.paymentMethod.type !== "manual") {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await check<null>("8.13b No subscription before the approval", 200, () =>
    request("GET", "/api/parents/subscription", { token: pA }),
    (d) => {
      if (d !== null) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.13c Pro endpoint still 403 before the approval", 403, () =>
    request("GET", `/api/parents/wallet?studentId=${student1.id}`, { token: pA })
  );
  await check<{ items: Array<{ id: string; status: string; receipt: string | null }> }>(
    "8.14 SA lists pending manual parent payments",
    200,
    () => request("GET", "/api/superadmin/parent-payments?status=pending&type=manual", { token: saToken }),
    (d) => {
      const p = d.items.find((x) => x.id === pending.paymentId);
      if (!p || !p.receipt) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.14b Reject without a reason -> 400", 400, () =>
    request("POST", `/api/superadmin/parent-payments/${pending.paymentId}/reject`, { token: saToken, body: {} })
  );
  await checkNegative("8.14c Delete the method while a payment is pending -> 409", 409, () =>
    request("DELETE", `/api/superadmin/payment-methods/${manualMethod.id}`, { token: saToken })
  );
  type NotificationItem = { alertType: string; studentId: string | null; tripId: string | null; referenceId: string | null };
  type PaymentStatusRes = { status: string; rejectReason: string | null; decidedAt: string | null; paymentMethod: { id: string; type: string } | null };
  await check<{ status: string; rejectReason: string }>("8.14d SA rejects the first payment with a reason", 200, () =>
    request("POST", `/api/superadmin/parent-payments/${pending.paymentId}/reject`, { token: saToken, body: { reason: "Receipt is unreadable" } }),
    (d) => {
      if (d.status !== "rejected" || d.rejectReason !== "Receipt is unreadable") throw new Error(JSON.stringify(d));
    }
  );
  await check<{ items: NotificationItem[] }>("8.14e Parent A reads a paymentRejected notification (no student, referenceId = payment)", 200, () =>
    request("GET", "/api/parents/notifications", { token: pA }),
    (d) => {
      const n = d.items.filter((x) => x.alertType === "paymentRejected" && x.referenceId === pending.paymentId);
      if (n.length !== 1 || n[0]!.studentId !== null || n[0]!.tripId !== null) throw new Error(JSON.stringify(d.items));
    }
  );
  await check<PaymentStatusRes>("8.14f GET /payments/{id} shows the reject reason and the method", 200, () =>
    request("GET", `/api/parents/payments/${pending.paymentId}`, { token: pA }),
    (d) => {
      if (d.status !== "rejected" || d.rejectReason !== "Receipt is unreadable" || !d.decidedAt || d.paymentMethod?.id !== manualMethod.id) {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await checkNegative("8.14g Reject again -> 409", 409, () =>
    request("POST", `/api/superadmin/parent-payments/${pending.paymentId}/reject`, { token: saToken, body: { reason: "again" } })
  );
  await checkNegative("8.14h A PDF receipt -> 400", 400, () =>
    request("POST", "/api/parents/subscribe", {
      token: pA,
      body: { parentPlanId: proPlan.id, paymentMethodId: manualMethod.id, receipt: { fileName: "r.pdf", mimeType: "application/pdf", base64: "JVBERi0xLjQK" } },
    })
  );
  const pending2 = await check<SubscribeRes>("8.14i Parent A sends a new receipt -> pending", 201, () =>
    request("POST", "/api/parents/subscribe", {
      token: pA,
      body: { parentPlanId: proPlan.id, paymentMethodId: manualMethod.id, receipt: fileUpload("receipt2.png") },
    })
  );
  await check<{ status: string }>("8.15 SA approves the payment", 200, () =>
    request("POST", `/api/superadmin/parent-payments/${pending2.paymentId}/approve`, { token: saToken }),
    (d) => {
      if (d.status !== "approved") throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.15b Approve again -> 409", 409, () =>
    request("POST", `/api/superadmin/parent-payments/${pending2.paymentId}/approve`, { token: saToken })
  );
  await check<{ items: NotificationItem[] }>("8.15c Parent A reads exactly one paymentApproved notification", 200, () =>
    request("GET", "/api/parents/notifications", { token: pA }),
    (d) => {
      const n = d.items.filter((x) => x.alertType === "paymentApproved" && x.referenceId === pending2.paymentId);
      if (n.length !== 1 || n[0]!.studentId !== null) throw new Error(JSON.stringify(d.items));
    }
  );
  await check<{ items: NotificationItem[] }>("8.15d The studentId filter excludes payment notifications", 200, () =>
    request("GET", `/api/parents/notifications?studentId=${s1.id}`, { token: pA }),
    (d) => {
      if (d.items.some((x) => x.alertType.startsWith("payment"))) throw new Error(JSON.stringify(d.items));
    }
  );
  const sub = await check<SubscriptionRes>("8.16 GET /subscription: active from today, no paymentReference", 200, () =>
    request("GET", "/api/parents/subscription", { token: pA }),
    (d) => {
      if (d?.status !== "active" || d.price !== 100.5 || d.startDate !== today || "paymentReference" in d) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.16b Subscribe again while active -> 409", 409, () =>
    request("POST", "/api/parents/subscribe", {
      token: pA,
      body: { parentPlanId: proPlan.id, paymentMethodId: manualMethod.id, receipt: fileUpload("receipt.png") },
    })
  );
  await check<ParentPlanRes>("8.17 SA edits the plan price (the subscription keeps its snapshot)", 200, () =>
    request("PUT", `/api/superadmin/parent-plans/${proPlan.id}`, { token: saToken, body: { price: 150, name: `Pro2 ${ts}` } })
  );
  await check<SubscriptionRes>("8.17b Subscription unchanged after the plan edit", 200, () =>
    request("GET", "/api/parents/subscription", { token: pA }),
    (d) => {
      if (d.id !== sub.id || d.price !== 100.5 || d.planName !== `Pro ${ts}`) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("8.18 Delete a plan with an active subscription -> 409", 409, () =>
    request("DELETE", `/api/superadmin/parent-plans/${proPlan.id}`, { token: saToken })
  );
  await check<{ items: Array<{ id: string; wallet?: { amount: number }; subscription: Record<string, unknown> | null; children: unknown[] }> }>(
    "8.19 SA /parents?hasActivePlan=true lists Parent A with wallet and subscription (no paymentReference)",
    200,
    () => request("GET", `/api/superadmin/parents?hasActivePlan=true&search=${encodeURIComponent(parentAPhone)}`, { token: saToken }),
    (d) => {
      const a = d.items.find((p) => p.id === parentA.user.id);
      if (
        !a ||
        !a.wallet ||
        typeof a.wallet.amount !== "number" ||
        a.subscription?.parentPlanId !== proPlan.id ||
        "paymentReference" in (a.subscription ?? {}) ||
        a.children.length < 1
      ) {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await check<{ items: Array<{ id: string; organizationId: string | null; organization: { id: string; name: string } | null }> }>(
    "8.19a SA /students lists all students with their organization details",
    200,
    () => request("GET", `/api/superadmin/students?search=${encodeURIComponent(student1.studentCode)}`, { token: saToken }),
    (d) => {
      const s = d.items.find((x) => x.id === student1.id);
      if (!s || s.organizationId !== org.id || s.organization?.id !== org.id) {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await check<{ subscribers: Array<{ id: string; plan: { id: string } | null }>; organizationsWithoutPlan: unknown[] }>(
    "8.19aa SA /subscribers returns subscribers with plan and organizationsWithoutPlan",
    200,
    () => request("GET", "/api/superadmin/subscribers", { token: saToken }),
    (d) => {
      if (
        !Array.isArray(d.subscribers) ||
        !Array.isArray(d.organizationsWithoutPlan) ||
        !d.subscribers.some((s) => s.id === org.id && s.plan?.id === plan.id)
      ) {
        throw new Error(JSON.stringify(d));
      }
    }
  );
  await check<Array<{ id: string; name: string; nameAr: string }>>(
    "8.19aba SA /subscribers/plans returns plan select list",
    200,
    () => request("GET", "/api/superadmin/subscribers/plans", { token: saToken }),
    (d) => {
      if (!Array.isArray(d) || !d.some((p) => p.id === plan.id)) throw new Error(JSON.stringify(d));
    }
  );
  await check<{ id: string; plan: { id: string } | null }>(
    "8.19ab SA /subscribers/assign-plan assigns plan to organization",
    200,
    () =>
      request("POST", "/api/superadmin/subscribers/assign-plan", {
        token: saToken,
        body: { organizationId: org.id, planId: plan.id },
      }),
    (d) => {
      if (d.id !== org.id || d.plan?.id !== plan.id) throw new Error(JSON.stringify(d));
    }
  );
  await check<{ studentId: string; walletBalance: number }>("8.19b Pro endpoint works after the approval (GET /wallet)", 200, () =>
    request("GET", `/api/parents/wallet?studentId=${student1.id}`, { token: pA }),
    (d) => {
      if (d.studentId !== student1.id || typeof d.walletBalance !== "number") throw new Error(JSON.stringify(d));
    }
  );
  await check<{ items: Array<{ id: string }> }>("8.20 SA /parents?hasActivePlan=false excludes subscribed parents", 200, () =>
    request("GET", `/api/superadmin/parents?hasActivePlan=false&search=${encodeURIComponent(parentAPhone)}`, { token: saToken }),
    (d) => {
      if (d.items.some((p) => p.id === parentA.user.id)) throw new Error(JSON.stringify(d));
    }
  );
  await check<{ summary: { parentsNum: number } }>("8.21 SA dashboard has parentsNum", 200, () =>
    request("GET", "/api/superadmin/dashboard", { token: saToken }),
    (d) => {
      if (typeof d.summary.parentsNum !== "number" || d.summary.parentsNum < 2) throw new Error(JSON.stringify(d.summary));
    }
  );
  await check("8.22 SA deletes the unused inactive plan", 200, () =>
    request("DELETE", `/api/superadmin/parent-plans/${hiddenPlan.id}`, { token: saToken })
  );
  await checkNegative("8.23 Parent token on /api/superadmin/parent-plans -> 403", 403, () =>
    request("GET", "/api/superadmin/parent-plans", { token: pA })
  );
  await checkNegative("8.24 Org token on /api/parents/subscription -> 403", 403, () =>
    request("GET", "/api/parents/subscription", { token: orgToken })
  );
  await checkNegative("8.25 Gateway callback with a bad HMAC / unknown payment -> 400", 400, () =>
    request("POST", "/api/payments/callback?hmac=bad", { body: { type: "TRANSACTION", obj: { id: 1, order: { merchant_order_id: pending.paymentId } } } })
  );
  await checkNegative("8.25b Same on the older alias path -> 400", 400, () =>
    request("POST", "/api/payments/paymob/processed?hmac=bad", { body: { type: "TRANSACTION", obj: { id: 1 } } })
  );
  await checkNegative("8.26 Parent token on /api/superadmin/parent-payments -> 403", 403, () =>
    request("GET", "/api/superadmin/parent-payments", { token: pA })
  );

  // ── 9. Contract v1.3 Phase 3: financial departments, bracelet, wallets, payouts ──
  // Uses ONE login (the financial department); see the limiter note above.
  const fdPhone = `+2019${String(ts).slice(-8)}`;
  const fdPassword = "FinPass12";
  const fd = await check<{ id: string }>("9.1 Org creates a financial department", 201, () =>
    request("POST", "/api/organization/financial-departments", {
      token: orgToken,
      body: { name: `Market ${ts}`, nameAr: "ماركت", phone: fdPhone, password: fdPassword, isOutsource: false },
    })
  );
  const fdOut = await check<{ id: string }>("9.2 Org creates an outsource department", 201, () =>
    request("POST", "/api/organization/financial-departments", {
      token: orgToken,
      body: { name: `Cafe ${ts}`, nameAr: "كافيه", phone: `+2018${String(ts).slice(-8)}`, password: fdPassword, isOutsource: true },
    })
  );
  await checkNegative("9.3 Department with a taken phone -> 409", 409, () =>
    request("POST", "/api/organization/financial-departments", {
      token: orgToken,
      body: { name: "Dup", nameAr: "مكرر", phone: fdPhone, password: fdPassword, isOutsource: false },
    })
  );
  await checkNegative("9.4 Org 2 cannot see org 1 department -> 404", 404, () =>
    request("GET", `/api/organization/financial-departments/${fd.id}`, { token: org2Token })
  );
  // v1.5 §12: the bracelet carries the student's studentCode; the student has no bracelet field.
  const bracelet = student1.studentCode;
  await check<Record<string, unknown>>("9.5 Student 1 has a studentCode and no braceletNfcId (v1.5)", 200, () =>
    request("GET", `/api/organization/students/${student1.id}`, { token: orgToken }),
    (d) => {
      if (d.studentCode !== bracelet || "braceletNfcId" in d) throw new Error(JSON.stringify(d));
    }
  );
  const fdLogin = await check<{ token: string; user: { organization: BrandRes } }>("9.6 Financial department login (with the organization logo)", 200, () =>
    request("POST", "/api/financial/login", { body: { phone: fdPhone, password: fdPassword } }),
    (d) => {
      if (!isOrgBrand(d.user.organization)) throw new Error(JSON.stringify(d.user));
    }
  );
  const fT = fdLogin.token;
  await checkNegative("9.7 Financial token on /api/parents/home -> 403", 403, () => request("GET", "/api/parents/home", { token: fT }));
  await checkNegative("9.8 Org token on /api/financial/profile -> 403", 403, () => request("GET", "/api/financial/profile", { token: orgToken }));
  await checkNegative("9.9 Profile update with isOutsource -> 400", 400, () =>
    request("PUT", "/api/financial/profile", { token: fT, body: { isOutsource: true } })
  );
  const cat = await check<{ id: string }>("9.10 Financial creates a category", 201, () =>
    request("POST", "/api/financial/categories", { token: fT, body: { name: "Drinks", nameAr: "مشروبات" } })
  );
  const prod = await check<{ id: string; variations: Array<{ id: string; price: number }> }>("9.11 Financial creates a product", 201, () =>
    request("POST", "/api/financial/products", {
      token: fT,
      body: {
        name: "Juice", nameAr: "عصير", categoryId: cat.id, isActive: true,
        variations: [
          { name: "Large", nameAr: "كبير", price: 12.5, isActive: true },
          { name: "Small", nameAr: "صغير", price: 7.25, isActive: true },
        ],
      },
    })
  );
  const vLarge = prod.variations.find((v) => v.price === 12.5)!;
  const vSmall = prod.variations.find((v) => v.price === 7.25)!;
  await checkNegative("9.12 Category in use cannot be deleted -> 409", 409, () => request("DELETE", `/api/financial/categories/${cat.id}`, { token: fT }));
  await checkNegative("9.13 Financial payout for a non-outsource department -> 403", 403, () =>
    request("POST", "/api/financial/payouts", { token: fT, body: { amount: 1 } })
  );
  const payBody = {
    studentCode: bracelet,
    items: [
      { productId: prod.id, variationId: vLarge.id, quantity: 2 },
      { productId: prod.id, variationId: vSmall.id, quantity: 1 },
    ],
  };
  await checkNegative("9.14 /pay without Idempotency-Key -> 400", 400, () => request("POST", "/api/financial/pay", { token: fT, body: payBody }));

  if (!paymobOn) {
    await checkNegative("9.15a Manual wallet charge without receipt -> 400", 400, () =>
      request("POST", "/api/parents/wallet/charge", {
        token: pA,
        body: { studentId: student1.id, amount: 100.25, paymentMethodId: manualMethod.id },
      })
    );
    const walletCharge = await check<{ paymentId: string; status: string }>(
      "9.15 Parent A charges student 1 wallet via manual paymentMethodId (100.25) -> pending",
      201,
      () =>
        request("POST", "/api/parents/wallet/charge", {
          token: pA,
          body: {
            studentId: student1.id,
            amount: 100.25,
            paymentMethodId: manualMethod.id,
            receipt: fileUpload("wallet-receipt.png"),
          },
          headers: { "Idempotency-Key": `charge-${ts}` },
        }),
      (d) => {
        if (d.status !== "pending" || !d.paymentId) throw new Error(JSON.stringify(d));
      }
    );
    await check<{ items: Array<{ id: string; purpose: string; status: string }> }>(
      "9.15b SA /parent-payments?purpose=wallet&status=pending lists the pending wallet charge",
      200,
      () => request("GET", "/api/superadmin/parent-payments?purpose=wallet&status=pending", { token: saToken }),
      (d) => {
        if (!d.items.some((p) => p.id === walletCharge.paymentId && p.purpose === "wallet" && p.status === "pending")) {
          throw new Error(JSON.stringify(d));
        }
      }
    );
    await check<{ id: string; status: string; purpose: string }>(
      "9.16 SA approves manual wallet charge -> credits student wallet",
      200,
      () => request("POST", `/api/superadmin/parent-payments/${walletCharge.paymentId}/approve`, { token: saToken }),
      (d) => {
        if (d.status !== "approved" || d.purpose !== "wallet") throw new Error(JSON.stringify(d));
      }
    );
    await check<{ items: Array<{ id: string; wallet: { amount: number } }> }>(
      "9.16b SA /parents reflects updated wallet amount (100.25)",
      200,
      () => request("GET", `/api/superadmin/parents?search=${encodeURIComponent(parentAPhone)}`, { token: saToken }),
      (d) => {
        const a = d.items.find((p) => p.id === parentA.user.id);
        if (!a || a.wallet.amount !== 100.25) throw new Error(JSON.stringify(d));
      }
    );
    await check("9.17 Parent A lists departments", 200, () => request("GET", "/api/parents/departments", { token: pA }));
    const block = await check<{ id: string }>("9.18 Parent A blocks the category", 201, () =>
      request("POST", "/api/parents/blocks", { token: pA, body: { studentId: student1.id, categoryId: cat.id, productId: null } })
    );
    await checkNegative("9.19 /pay of a blocked category -> 403", 403, () =>
      request("POST", "/api/financial/pay", { token: fT, body: payBody, headers: { "Idempotency-Key": `pay-blocked-${ts}` } })
    );
    // Parent B has no Pro plan (403 at the gate); with one it would be 404 (not their block).
    await checkNegative("9.20 Parent B cannot delete Parent A block -> 403/404", 404, async () => {
      const res = await request("DELETE", `/api/parents/blocks/${block.id}`, { token: pB });
      return res.status === 403 ? { ...res, status: 404 } : res;
    });
    await check("9.20b Parent B logout", 200, () => request("POST", "/api/parents/logout", { token: pB }));
    await checkNegative("9.20c Revoked parent token -> 401", 401, () => request("GET", "/api/parents/profile", { token: pB }));
    await check("9.21 Parent A removes the block", 200, () => request("DELETE", `/api/parents/blocks/${block.id}`, { token: pA }));
    await check<{ student: { id: string; studentImage: string | null } }>("9.21b /pay/scan shows the child's photo", 200, () =>
      request("POST", "/api/financial/pay/scan", { token: fT, body: { studentCode: bracelet } }),
      (d) => {
        if (d.student.id !== student1.id || !d.student.studentImage) throw new Error(JSON.stringify(d));
      }
    );
    await checkNegative("9.21c /pay/scan with an unknown code -> 404", 404, () =>
      request("POST", "/api/financial/pay/scan", { token: fT, body: { studentCode: "STU-NOPE" } })
    );
    await check("9.21d /pay/reject", 200, () => request("POST", "/api/financial/pay/reject", { token: fT, body: { studentCode: bracelet } }));
    await check<NotificationPage>("9.21e Parent A got braceletUsedByOther", 200, () =>
      request("GET", `/api/parents/notifications?studentId=${student1.id}`, { token: pA }),
      (d) => {
        const n = d.items[0];
        if (n?.alertType !== "braceletUsedByOther" || n.tripId !== null || n.studentId !== student1.id) throw new Error(JSON.stringify(n));
      }
    );
    const payKey = { "Idempotency-Key": `pay-${ts}` };
    const purchase = await check<{ id: string; status: string; total: number; studentWalletBalance: number; student: { studentImage: string | null } }>("9.22 /pay 2x12.50 + 7.25 = 32.25", 201, () =>
      request("POST", "/api/financial/pay", { token: fT, body: payBody, headers: payKey }),
      (d) => {
        if (d.total !== 32.25 || d.studentWalletBalance !== 68 || d.status !== "accepted" || !d.student.studentImage) throw new Error(JSON.stringify(d));
      }
    );
    await check<{ id: string }>("9.23 Same key replays the purchase", 201, async () => {
      const res = await request<{ id: string }>("POST", "/api/financial/pay", { token: fT, body: payBody, headers: payKey });
      if (res.headers?.get("idempotent-replay") !== "true") throw new Error("missing Idempotent-Replay header");
      return res;
    }, (d) => {
      if (d.id !== purchase.id) throw new Error(JSON.stringify(d));
    });
    await checkNegative("9.24 Same key with another body -> 422", 422, () =>
      request("POST", "/api/financial/pay", { token: fT, body: { ...payBody, items: [payBody.items[0]] }, headers: payKey })
    );
    await checkNegative("9.25 Insufficient balance -> 400", 400, () =>
      request("POST", "/api/financial/pay", {
        token: fT,
        body: { studentCode: bracelet, items: [{ productId: prod.id, variationId: vLarge.id, quantity: 10 }] },
        headers: { "Idempotency-Key": `pay-big-${ts}` },
      })
    );
    await check("9.26 Financial dashboard", 200, () => request("GET", `/api/financial/dashboard?startDate=${today}&endDate=${today}`, { token: fT }));
    await check<{ totalSales: number }>("9.27 Financial report", 200, () =>
      request("GET", `/api/financial/reports?startDate=${today}&endDate=${today}`, { token: fT }),
      (d) => {
        if (d.totalSales !== 32.25) throw new Error(JSON.stringify(d));
      }
    );
    await check<{ dailyLimit: number; spentToday: number; remaining: number }>("9.27b Daily limit 40: spentToday 32.25, remaining 7.75 (v1.6)", 200, () =>
      request("PUT", "/api/parents/purchase-limits", { token: pA, body: { studentId: student1.id, dailyLimit: 40 } }),
      (d) => {
        if (d.spentToday !== 32.25 || d.remaining !== 7.75) throw new Error(JSON.stringify(d));
      }
    );
    await checkNegative("9.27c Sale above the daily limit -> 400", 400, async () => {
      const res = await request("POST", "/api/financial/pay", { token: fT, body: payBody, headers: { "Idempotency-Key": `pay-limit-${ts}` } });
      if ((res.body as { message?: string }).message !== "Daily limit exceeded") throw new Error(JSON.stringify(res.body));
      return res;
    });
    await check("9.27d Remove the daily limit", 200, () =>
      request("PUT", "/api/parents/purchase-limits", { token: pA, body: { studentId: student1.id, dailyLimit: null } })
    );
    await check<{ items: Array<{ status: string; rejectReason: string | null }> }>("9.28 Parent A purchase history with rejected sales", 200, () =>
      request("GET", `/api/parents/purchases?studentId=${student1.id}`, { token: pA }),
      (d) => {
        for (const reason of ["Purchase blocked", "Insufficient balance", "Daily limit exceeded"]) {
          if (!d.items.some((p) => p.status === "rejected" && p.rejectReason === reason)) throw new Error(`missing ${reason}`);
        }
        if (d.items.filter((p) => p.status === "accepted").length !== 1) throw new Error(JSON.stringify(d.items));
      }
    );
    await check("9.29 Parent A wallet transactions", 200, () => request("GET", `/api/parents/wallet/transactions?studentId=${student1.id}`, { token: pA }));
    await checkNegative("9.30 Org payout for an outsource department -> 403", 403, () =>
      request("POST", `/api/organization/financial-departments/${fdOut.id}/payouts`, { token: orgToken, body: { amount: 1 } })
    );
    await checkNegative("9.31 Org payout above the balance -> 400", 400, () =>
      request("POST", `/api/organization/financial-departments/${fd.id}/payouts`, { token: orgToken, body: { amount: 32.26 } })
    );
    const payout1 = await check<{ id: string }>("9.32 Org requests a payout of 20", 201, () =>
      request("POST", `/api/organization/financial-departments/${fd.id}/payouts`, { token: orgToken, body: { amount: 20, note: "Week 1" } })
    );
    await checkNegative("9.33 isOutsource locked while a payout is pending -> 409", 409, () =>
      request("PUT", `/api/organization/financial-departments/${fd.id}`, { token: orgToken, body: { isOutsource: true } })
    );
    await check("9.34 SA lists pending payouts", 200, () => request("GET", `/api/superadmin/payouts?status=pending&organizationId=${org.id}`, { token: saToken }));
    await checkNegative("9.35 Reject without a reason -> 400", 400, () => request("POST", `/api/superadmin/payouts/${payout1.id}/reject`, { token: saToken, body: {} }));
    await check("9.36 SA rejects the payout", 200, () =>
      request("POST", `/api/superadmin/payouts/${payout1.id}/reject`, { token: saToken, body: { reason: "Does not match" } })
    );
    await checkNegative("9.37 Approve after reject -> 409", 409, () => request("POST", `/api/superadmin/payouts/${payout1.id}/approve`, { token: saToken }));
    const payout2 = await check<{ id: string }>("9.38 Org requests a payout of 30 (Idempotency-Key)", 201, () =>
      request("POST", `/api/organization/financial-departments/${fd.id}/payouts`, {
        token: orgToken, body: { amount: 30 }, headers: { "Idempotency-Key": `payout-${ts}` },
      })
    );
    await check("9.39 SA approves", 200, () => request("POST", `/api/superadmin/payouts/${payout2.id}/approve`, { token: saToken }));
    await check<{ availableBalance: number; pendingPayout: number }>("9.40 Department wallet = 2.25, nothing pending", 200, () =>
      request("GET", "/api/financial/wallet", { token: fT }),
      (d) => {
        if (d.availableBalance !== 2.25 || d.pendingPayout !== 0) throw new Error(JSON.stringify(d));
      }
    );
    await checkNegative("9.41 Delete a department with products -> 409", 409, () =>
      request("DELETE", `/api/organization/financial-departments/${fd.id}`, { token: orgToken })
    );
    await checkNegative("9.42 Delete a sold product -> 409", 409, () => request("DELETE", `/api/financial/products/${prod.id}`, { token: fT }));
  } else {
    console.log("INFO 9.15+ skipped: Paymob is configured, so Parent A has no Pro plan in this run.");
  }
  await check("9.43 Financial logout", 200, () => request("POST", "/api/financial/logout", { token: fT }));
  await checkNegative("9.44 Revoked financial token -> 401", 401, () => request("GET", "/api/financial/profile", { token: fT }));
  console.log("INFO run `npm run reconcile` now: every balance must match its ledger.");

  // ── 10. Contract v1.3 Phase 4: Socket.IO live tracking (§0.10) ──
  // No login here (the limiter is already used up): existing tokens only.
  type SocketAck = { ok: boolean; message?: string };
  const sockets: ClientSocket[] = [];
  const openSocket = (token: string | undefined) => {
    const s = ioClient(BASE_URL, {
      path: "/socket.io",
      transports: ["websocket"],
      reconnection: false,
      forceNew: true,
      ...(token !== undefined ? { auth: { token } } : {}),
    });
    sockets.push(s);
    return s;
  };
  const socketConnects = (token: string) =>
    new Promise<ClientSocket>((resolve, reject) => {
      const s = openSocket(token);
      s.once("connect", () => resolve(s));
      s.once("connect_error", (err: Error) => reject(new Error(`connect_error: ${err.message}`)));
    });
  const socketRejected = (token: string | undefined) =>
    new Promise<string>((resolve, reject) => {
      const s = openSocket(token);
      s.once("connect", () => reject(new Error("connected but should be rejected")));
      s.once("connect_error", (err: Error) => resolve(err.message));
    });
  /** Resolves with the first `name` event whose payload matches, or rejects after `ms`. */
  const socketEvent = <T extends Record<string, unknown>>(s: ClientSocket, name: string, match: (p: T) => boolean = () => true, ms = 3000) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        s.off(name, handler);
        reject(new Error(`no matching ${name} within ${ms} ms`));
      }, ms);
      const handler = (p: T) => {
        if (!match(p)) return;
        clearTimeout(timer);
        s.off(name, handler);
        resolve(p);
      };
      s.on(name, handler);
    });
  const collect = (s: ClientSocket, name: string) => {
    const got: Array<Record<string, unknown>> = [];
    s.on(name, (p: Record<string, unknown>) => got.push(p));
    return got;
  };
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function checkSocket(label: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
      passed++;
      console.log(`PASS [WS] ${label}`);
    } catch (err) {
      failed++;
      console.error(`FAIL [WS] ${label} -> ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  await checkSocket("10.1 Handshake without a token is rejected", async () => {
    const m = await socketRejected(undefined);
    if (m !== "Missing or invalid authorization token") throw new Error(m);
  });
  await checkSocket("10.2 Handshake with a revoked token (driver 2 logged out) is rejected", async () => {
    const m = await socketRejected(drv2Login.token);
    if (m !== "Token has been invalidated") throw new Error(m);
  });
  await checkSocket("10.3 Super admin token cannot use live tracking", async () => {
    const m = await socketRejected(saToken);
    if (m !== "This account cannot use live tracking") throw new Error(m);
  });

  const wsOrg = await socketConnects(orgToken);
  const wsOrg2 = await socketConnects(org2Token);
  const wsParentA = await socketConnects(pA);
  const wsDriver = await socketConnects(drvToken);
  console.log("PASS [WS] 10.4 Org 1, org 2, parent A and driver sockets connected");
  passed++;
  const org2Got = collect(wsOrg2, "trip:status");
  const org2Locations = collect(wsOrg2, "trip:location");

  const trip4Name = `Live Ride ${ts}`;
  await check<{ id: string }>("10.5 Create trip 4 for today (student 1 at stop 1)", 201, () =>
    request("POST", "/api/organization/trips", {
      token: orgToken,
      body: {
        rideName: trip4Name,
        rideNameAr: `رحلة مباشرة ${ts}`,
        rideType: "morning",
        frequency: "once",
        startDate: today,
        startTime: "10:00",
        driverId: driver1.id,
        vehicleId: vehicle.id,
        routeId: route3.id,
        students: [{ studentId: student1.id, pickupPointId: pp1.id }],
      },
    })
  );
  const drvTrips4 = await check<Array<{ id: string; rideName: string }>>("10.6 Driver GET /trips (trip 4 run id)", 200, () =>
    request("GET", "/api/drivers/trips", { token: drvToken })
  );
  const run4Id = drvTrips4.find((t) => t.rideName === trip4Name)?.id;
  if (!run4Id) throw new Error("Trip 4 run not found in driver trips");

  await checkSocket("10.7 location:update before the start -> ok:false (not in progress)", async () => {
    const ack = (await wsDriver.timeout(3000).emitWithAck("location:update", { tripId: run4Id, lat: 30.05, lng: 31.33 })) as SocketAck;
    if (ack.ok || ack.message !== "Trip is not in progress") throw new Error(JSON.stringify(ack));
  });

  {
    const startStatus = socketEvent<{ tripId: string; tripStatus: string; pickupPointId: string | null; pickupPointStatus: string | null }>(
      wsOrg,
      "trip:status",
      (p) => p.tripId === run4Id
    );
    const parentStatus = socketEvent(wsParentA, "trip:status", (p) => p.tripId === run4Id);
    await check("10.8 Driver starts trip 4 (HTTP)", 200, () => request("POST", "/api/drivers/trip/start", { token: drvToken, body: { tripId: run4Id } }));
    await checkSocket("10.9 Org 1 gets trip:status inProgress, stop 1 approaching", async () => {
      const p = await startStatus;
      if (p.tripStatus !== "inProgress" || p.pickupPointId !== pp1.id || p.pickupPointStatus !== "approaching") throw new Error(JSON.stringify(p));
    });
    if (parentStatus) {
      await checkSocket("10.10 Parent A (Pro with tracking) gets the same trip:status", async () => {
        await parentStatus;
      });
    }
  }

  await pause(1100);
  {
    const atOrg = socketEvent<{ tripId: string; lat: number; lng: number; recordedAt: string }>(wsOrg, "trip:location", (p) => p.tripId === run4Id);
    await checkSocket("10.11 Driver location:update -> ack ok, org 1 gets trip:location", async () => {
      const ack = (await wsDriver.timeout(3000).emitWithAck("location:update", { tripId: run4Id, lat: 30.0561, lng: 31.3301 })) as SocketAck;
      if (!ack.ok) throw new Error(JSON.stringify(ack));
      const p = await atOrg;
      if (p.lat !== 30.0561 || p.lng !== 31.3301 || !p.recordedAt) throw new Error(JSON.stringify(p));
    });
  }
  await checkSocket("10.12 A second location inside one second is dropped", async () => {
    const ack = (await wsDriver.timeout(3000).emitWithAck("location:update", { tripId: run4Id, lat: 30.06, lng: 31.34 })) as SocketAck;
    if (ack.ok || ack.message !== "Too many location updates") throw new Error(JSON.stringify(ack));
  });
  await pause(1100);
  await checkSocket("10.13 Invalid latitude -> ok:false", async () => {
    const ack = (await wsDriver.timeout(3000).emitWithAck("location:update", { tripId: run4Id, lat: 91, lng: 31.34 })) as SocketAck;
    if (ack.ok) throw new Error(JSON.stringify(ack));
  });
  await checkSocket("10.14 A parent cannot send locations", async () => {
    const ack = (await wsParentA.timeout(3000).emitWithAck("location:update", { tripId: run4Id, lat: 30, lng: 31 })) as SocketAck;
    if (ack.ok || ack.message !== "Only drivers and coordinators can send locations") throw new Error(JSON.stringify(ack));
  });

  {
    const arrived = socketEvent<{ tripId: string; pickupPointId: string; pickupPointStatus: string; currentPickupPointId: string }>(
      wsOrg,
      "trip:status",
      (p) => p.tripId === run4Id && p.pickupPointStatus === "arrived"
    );
    await check("10.15 Arrive stop 1 (HTTP)", 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run4Id, pickupPointId: pp1.id }));
    await checkSocket("10.16 trip:status arrived at stop 1", async () => {
      const p = await arrived;
      if (p.pickupPointId !== pp1.id || p.currentPickupPointId !== pp1.id) throw new Error(JSON.stringify(p));
    });
  }
  {
    // Attendance needs no Pro plan: parent A gets student:attendance in every mode.
    const absent = socketEvent<{ studentId: string; tripId: string; status: string; rideType: string }>(
      wsParentA,
      "student:attendance",
      (p) => p.tripId === run4Id
    );
    await check("10.17 Boarding stop 1 without student 1 (absent)", 200, drive("/api/drivers/trip/pickup-point/boarding", { tripId: run4Id, pickupPointId: pp1.id, studentIds: [] }));
    await checkSocket("10.18 Parent A gets student:attendance absent", async () => {
      const p = await absent;
      if (p.studentId !== student1.id || p.status !== "absent" || p.rideType !== "morning") throw new Error(JSON.stringify(p));
    });
  }
  // Route 3 has three stops; a trip ends only when every stop is completed (§3.5).
  await check("10.18b Complete stop 1 (HTTP)", 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run4Id, pickupPointId: pp1.id }));
  for (const [label, pp] of [["2", pp2], ["3", pp3]] as const) {
    await check(`10.18c Arrive stop ${label}`, 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run4Id, pickupPointId: pp.id }));
    await check(`10.18d Boarding stop ${label} (nobody waits there)`, 200, drive("/api/drivers/trip/pickup-point/boarding", { tripId: run4Id, pickupPointId: pp.id, studentIds: [] }));
    await check(`10.18e Complete stop ${label}`, 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run4Id, pickupPointId: pp.id }));
  }
  {
    const ended = socketEvent<{ tripId: string; tripStatus: string; pickupPointId: string | null; pickupPointStatus: string | null }>(
      wsOrg,
      "trip:status",
      (p) => p.tripId === run4Id && p.tripStatus === "finished"
    );
    await check("10.19 End trip 4 (HTTP)", 200, drive("/api/drivers/trip/end", { tripId: run4Id }));
    await checkSocket("10.20 trip:status finished with null stop fields", async () => {
      const p = await ended;
      if (p.pickupPointId !== null || p.pickupPointStatus !== null) throw new Error(JSON.stringify(p));
    });
  }
  await pause(300);
  await checkSocket("10.21 Org 2 received none of org 1's trip events", async () => {
    const leaked = [...org2Got, ...org2Locations].filter((p) => p.tripId === run4Id);
    if (leaked.length > 0) throw new Error(JSON.stringify(leaked));
  });
  for (const s of sockets) s.disconnect();

  console.log(`\nE2E Summary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("\nE2E aborted:", err);
  process.exit(1);
});
