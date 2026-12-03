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

  // ── 6. Contract v2: global students ───────────────────────────────────────
  // NOTE: the shared login rate limiter allows 10 attempts / 15 min per IP.
  // This flow uses exactly 10 (5 logins above + 4 parent signups + 1 parent
  // login below), so run it at most once per 15 minutes.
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

  await checkNegative("6.9 add-existing: student on an inProgress trip of the old org -> 409", 409, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: student1.id, grade: "1", classroom: "A", zoneId: zone.id },
    })
  );

  await check<StudentRes>("6.10 add-existing: student in no org joins org 1, identity unchanged", 200, () =>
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

  await check<StudentRes>("6.11a Transfer Nour from org 2 to org 1, identity unchanged", 200, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: studentN.id, grade: "3", classroom: "A", zoneId: zone.id },
    }),
    (d) => {
      if (d.studentCode !== studentN.studentCode || d.name !== studentN.name || d.parentNum !== studentN.parentNum) {
        throw new Error(`Identity changed: ${JSON.stringify(d)}`);
      }
    }
  );
  await checkNegative("6.11b Org 2 lost Nour -> GET 404", 404, () =>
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
      if (d.items.some((s) => [student1.id, student2.id, studentN.id, zed.id].includes(s.id))) {
        throw new Error("Org 2 list leaked org 1 students");
      }
    }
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
  await check<StudentRes>("6.14c Transfer student 2 to org 2 (no inProgress run)", 200, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: org2Token,
      body: { studentId: student2.id, grade: "4", classroom: "B", zoneId: zone.id },
    })
  );
  await check<{ students: Array<{ id: string }> }>("6.14d Old org's notStarted trip lost the student", 200, () =>
    request("GET", `/api/organization/trips/${trip4.id}`, { token: orgToken }),
    (d) => {
      if (d.students.some((s) => s.id === student2.id)) throw new Error("Student still on trip 4");
    }
  );
  await check<{ students: Array<{ id: string }> }>("6.14e Old org's finished trip keeps the history row", 200, () =>
    request("GET", `/api/organization/trips/${trip.id}`, { token: orgToken }),
    (d) => {
      if (!d.students.some((s) => s.id === student2.id)) throw new Error("History row removed from trip 1");
    }
  );
  await check<StudentRes>("6.14f Move student 2 back to org 1", 200, () =>
    request("POST", "/api/organization/students/add-existing", {
      token: orgToken,
      body: { studentId: student2.id, grade: "4", classroom: "B", zoneId: zone.id },
    })
  );

  // ── 7. Contract v2: parent app ────────────────────────────────────────────
  type ParentChildRes = Array<{
    id: string;
    studentCode: string;
    grade: string | null;
    organizationName: string | null;
    organizationNameAr: string | null;
    pickupPointId: string | null;
  }>;
  type NotificationPage = {
    items: Array<{ studentId: string; alertType: string; pickupPointId: string; tripId: string; order: number }>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
  const parentAPhone = `+2016${String(ts).slice(-8)}`;
  const parentBPhone = `+2017${String(ts).slice(-8)}`;
  const parentPassword = "ParentPass1";

  await check<unknown>("7.1 Parent signup with an unknown code -> 400", 400, async () => {
    const res = await request("POST", "/api/parents/signup", {
      body: { name: "X", phone: `+2018${String(ts).slice(-8)}`, password: parentPassword, studentCodes: ["STU-NOPE"] },
    });
    if (res.status === 400 && !res.body.errors?.some((e) => e.field === "studentCodes")) {
      throw new Error(`errors[].field is not studentCodes: ${JSON.stringify(res.body)}`);
    }
    return res;
  });

  const parentA = await check<{ token: string; user: { id: string; name: string; phone: string; image: string | null } }>(
    "7.2 Parent A signup with student 1 + Nour",
    201,
    () =>
      request("POST", "/api/parents/signup", {
        body: { name: "Parent A", phone: parentAPhone, password: parentPassword, studentCodes: [s1.studentCode, studentN.studentCode] },
      }),
    (d) => {
      if (!d.token || d.user.phone !== parentAPhone || d.user.image !== null) throw new Error(JSON.stringify(d));
    }
  );
  await checkNegative("7.3 Parent signup with a taken phone -> 409", 409, () =>
    request("POST", "/api/parents/signup", {
      body: { name: "Dup", phone: parentAPhone, password: parentPassword, studentCodes: [s1.studentCode] },
    })
  );
  const parentB = await check<{ token: string; user: { id: string } }>(
    "7.4 Parent B signup with student 1 (same student, 2nd parent)",
    201,
    () =>
      request("POST", "/api/parents/signup", {
        body: { name: "Parent B", phone: parentBPhone, password: parentPassword, studentCodes: [s1.studentCode] },
      })
  );
  const parentALogin = await check<{ token: string; user: { id: string } }>("7.5 Parent A login", 200, () =>
    request("POST", "/api/parents/login", { body: { phone: parentAPhone, password: parentPassword } })
  );
  const pA = parentALogin.token;
  const pB = parentB.token;
  if (parentALogin.user.id !== parentA.user.id) throw new Error("Login returned another parent");

  await check<ParentChildRes>("7.6 Parent A GET /children", 200, () => request("GET", "/api/parents/children", { token: pA }), (d) => {
    if (d.length !== 2) throw new Error(`Expected 2 children, got ${d.length}`);
    const c1 = d.find((c) => c.id === student1.id);
    if (!c1 || c1.organizationName !== `Org ${ts}` || c1.grade !== s1.grade) throw new Error(JSON.stringify(d));
  });
  await checkNegative("7.7a POST /children with a code already linked -> 409", 409, () =>
    request("POST", "/api/parents/children", { token: pB, body: { studentCodes: [s1.studentCode] } })
  );
  await checkNegative("7.7b POST /children with an unknown code -> 400", 400, () =>
    request("POST", "/api/parents/children", { token: pB, body: { studentCodes: ["STU-NOPE"] } })
  );
  await check<ParentChildRes>("7.7c Parent B links Zed", 200, () =>
    request("POST", "/api/parents/children", { token: pB, body: { studentCodes: [zed.studentCode] } }),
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
    "id", "rideName", "rideNameAr", "rideType", "date", "startTime", "status",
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

  const drive = (path: string, body: Record<string, string>) => () => request("POST", path, { token: drvToken, body });
  await check("7.11 Driver starts trip 3", 200, drive("/api/drivers/trip/start", { tripId: run3Id }));
  await check("7.12 Arrive stop 1", 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp1.id }));
  await checkNegative("7.13 Retry arrive stop 1 -> 409 (no duplicate notifications)", 409, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp1.id }));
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

  await check("7.17 Complete stop 2", 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run3Id, pickupPointId: pp2.id }));
  await check("7.18 Arrive stop 3", 200, drive("/api/drivers/trip/pickup-point/arrive", { tripId: run3Id, pickupPointId: pp3.id }));
  await check("7.19 Complete stop 3", 200, drive("/api/drivers/trip/pickup-point/complete", { tripId: run3Id, pickupPointId: pp3.id }));
  await check("7.20 End trip 3", 200, drive("/api/drivers/trip/end", { tripId: run3Id }));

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
      if (d.items.length !== 4 || d.pagination.total !== 6 || d.pagination.totalPages !== 2) throw new Error(JSON.stringify(d.pagination));
      if (d.items.some((n) => n.studentId !== studentN.id)) throw new Error("Filter leaked other children");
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
  await check<Record<string, unknown>>("7.26b PUT /profile name + image + password (password never returned)", 200, () =>
    request("PUT", "/api/parents/profile", {
      token: pA,
      body: { name: "Parent A2", password: "NewPass99", image: fileUpload("parent.png") },
    }),
    (d) => {
      if (d.name !== "Parent A2" || typeof d.image !== "string" || "password" in d) throw new Error(JSON.stringify(d));
    }
  );

  await check("7.27a Parent B logout", 200, () => request("POST", "/api/parents/logout", { token: pB }));
  await checkNegative("7.27b Revoked parent token -> 401", 401, () => request("GET", "/api/parents/profile", { token: pB }));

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

  console.log(`\nE2E Summary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("\nE2E aborted:", err);
  process.exit(1);
});
