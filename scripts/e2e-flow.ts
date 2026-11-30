import "dotenv/config";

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
  body: { message?: string; data?: T; errors?: Array<{ field: string; message: string }> };
};

async function request<T = unknown>(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {}
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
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

  return { status: res.status, body: parsed };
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

  const orgEmail = `org-${ts}@kidsero.test`;
  const orgPassword = "OrgPassword123!";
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

  const student1 = await check<{ id: string }>(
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
  const trips2 = await check<Array<{ id: string }>>(
    "5.0f Driver GET /trips for trip 2 runId",
    200,
    () => request("GET", "/api/drivers/trips", { token: drvToken })
  );
  const run2Id = trips2[0]!.id;

  await check(
    "5.0g Start trip 2",
    200,
    () => request("POST", "/api/drivers/trip/start", { token: drvToken, body: { tripId: run2Id } })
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
        body: { tripId: run2Id },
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

  console.log(`\nE2E Summary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("\nE2E aborted:", err);
  process.exit(1);
});
