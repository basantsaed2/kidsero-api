/**
 * End-to-end check of contract v1.7 (Aboneh) against a running server and a real
 * database: `npm run e2e:aboneh`. Same environment as `npm run e2e` (BASE_URL and
 * the seeded super admin). It creates its own organizations, parent and trips.
 */
import "dotenv/config";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const SUPERADMIN_EMAIL = process.env.SEED_SUPERADMIN_EMAIL ?? "admin@kidsero.com";
const SUPERADMIN_PASSWORD = process.env.SEED_SUPERADMIN_PASSWORD ?? "ChangeMe123!";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const image = (fileName: string) => ({ fileName, mimeType: "image/png", base64: PNG });

// Responses are checked field by field below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

let passed = 0;
let failed = 0;

async function call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json().catch(() => ({}))) as Json;
  return { status: res.status, json };
}

function report(label: string, ok: boolean, detail: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

/** Calls, checks the status and (optionally) the data, and returns the data. */
async function step(
  label: string,
  status: number,
  request: ReturnType<typeof call>,
  ok: (data: Json) => boolean = () => true
): Promise<Json> {
  const res = await request;
  report(label, res.status === status && ok(res.json.data), { status: res.status, body: res.json });
  if (status < 400 && res.status !== status) throw new Error(`Cannot continue after: ${label}`);
  return res.json.data;
}

const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(Date.now() + offset * 86_400_000));

async function main() {
  const ts = Date.now();
  const tail = String(ts).slice(-8);
  const SA = "/api/superadmin";
  const ORG = "/api/organization";
  const PAR = "/api/parents";
  const today = day(0);

  // ── Setup ────────────────────────────────────────────────────────────────
  const sa = (await step("0.1 Super admin login", 200, call("POST", `${SA}/login`, undefined, { email: SUPERADMIN_EMAIL, password: SUPERADMIN_PASSWORD }))).token;
  const country = await step("0.2 Country", 201, call("POST", `${SA}/country`, sa, { name: `AC ${ts}`, nameAr: `د ${ts}` }));
  const city = await step("0.3 City", 201, call("POST", `${SA}/city`, sa, { name: `ACity ${ts}`, nameAr: `م ${ts}`, countryId: country.id }));
  const type = await step("0.4 School type", 201, call("POST", `${SA}/organization/type`, sa, { name: `ASchool ${ts}`, nameAr: `مد ${ts}` }));
  const vehicleType = await step("0.5 Vehicle type", 201, call("POST", `${SA}/vehicle/type`, sa, { name: `AVan ${ts}`, nameAr: `ف ${ts}`, capacity: 2, status: "active" }));
  const plan = await step("0.6 Plan", 201, call("POST", `${SA}/plan`, sa, {
    name: `APlan ${ts}`, nameAr: `خ ${ts}`, pricePerStudent: 1, pricePerVehicle: 1, features: ["a"], featuresAr: ["a"], freeStudentLimit: 0, freeVehicleLimit: 0,
  }));
  const zone = await step("0.7 Zone", 201, call("POST", `${SA}/zones`, sa, {
    name: `AZone ${ts}`, nameAr: `من ${ts}`, cityId: city.id, zoneType: "circle", centerOfCoverageArea: { lat: 30.05, lng: 31.33 }, coverageAreaRadius: 2000,
  }));
  const identity = (email: string, name: string) => ({
    name, nameAr: name, email, phone: `+2010${tail}`, address: "12 Street", addressAr: "12 شارع", password: "123456",
    cityId: city.id, countryId: country.id, status: "active",
  });
  const schoolEmail = `aschool-${ts}@kidsero.test`;
  const school = await step("0.8 School", 201, call("POST", `${SA}/organization`, sa, {
    ...identity(schoolEmail, `ASchool ${ts}`), orgTypeId: type.id, planId: plan.id, orgCollectCash: false,
  }));

  // ── §19 Super admin ──────────────────────────────────────────────────────
  const abonehEmail = `aboneh-${ts}@kidsero.test`;
  const base = identity(abonehEmail, `City Ride ${ts}`);
  await step("19.1 planId -> 400", 400, call("POST", `${SA}/aboneh`, sa, { ...base, billingModel: "percentage", percentage: 10, planId: plan.id }));
  await step("19.2 Fields of the other model -> 400", 400, call("POST", `${SA}/aboneh`, sa, { ...base, billingModel: "percentage", percentage: 10, fixedAmount: 5 }));
  await step("19.3 percentage above 100 -> 400", 400, call("POST", `${SA}/aboneh`, sa, { ...base, billingModel: "percentage", percentage: 101 }));
  const aboneh = await step("19.4 Create (fixed)", 201, call("POST", `${SA}/aboneh`, sa, { ...base, billingModel: "fixed", fixedPeriod: "monthly", fixedAmount: 900, logo: null }),
    (d) => d.orgTypeCode === "aboneh" && d.planId === null && d.percentage === null && d.logo === null && !("password" in d));
  await step("19.5 PUT to percentage clears the fixed fields", 200, call("PUT", `${SA}/aboneh/${aboneh.id}`, sa, { billingModel: "percentage", percentage: 10 }),
    (d) => d.percentage === 10 && d.fixedAmount === null && d.fixedPeriod === null);
  await step("19.6 List with filters", 200, call("GET", `${SA}/aboneh?search=${ts}&billingModel=percentage&status=active`, sa), (d) => d.items.length === 1 && d.items[0].id === aboneh.id);
  await step("19.7 A school id -> 404", 404, call("GET", `${SA}/aboneh/${school.id}`, sa));
  await step("19.8 An Aboneh id on /organization -> 404", 404, call("GET", `${SA}/organization/${aboneh.id}`, sa));
  await step("19.9 GET /organization lists the school, not the Aboneh", 200, call("GET", `${SA}/organization?search=${ts}`, sa),
    (d) => d.items.some((o: Json) => o.id === school.id) && !d.items.some((o: Json) => o.id === aboneh.id));
  const types = await step("19.10 Organization types", 200, call("GET", `${SA}/organization/type?limit=100&search=Aboneh`, sa));
  const builtIn = (types.items ?? types).find((t: Json) => t.name === "Aboneh");
  report("19.11 The built-in type exists", Boolean(builtIn), types);
  await step("19.12 The built-in type cannot be deleted -> 409", 409, call("DELETE", `${SA}/organization/type/${builtIn.id}`, sa));
  await step("19.13 The built-in type cannot be renamed -> 409", 409, call("PUT", `${SA}/organization/type/${builtIn.id}`, sa, { name: `X ${ts}` }));
  await step("19.14 POST /organization with the Aboneh type -> 400", 400, call("POST", `${SA}/organization`, sa, {
    ...identity(`x-${ts}@kidsero.test`, "X"), orgTypeId: builtIn.id, planId: plan.id, orgCollectCash: false,
  }));

  // ── §20 Dashboards ───────────────────────────────────────────────────────
  const abLogin = await step("20.1 Aboneh login", 200, call("POST", `${ORG}/login`, undefined, { email: abonehEmail, password: "123456" }), (d) => d.user.orgTypeCode === "aboneh");
  const scLogin = await step("20.2 School login", 200, call("POST", `${ORG}/login`, undefined, { email: schoolEmail, password: "123456" }), (d) => d.user.orgTypeCode === null);
  const ab: string = abLogin.token;
  const sc: string = scLogin.token;
  for (const [method, path] of [
    ["POST", "/students"], ["PUT", "/students/x"], ["DELETE", "/students/x"], ["POST", "/students/import"],
    ["POST", "/students/add-existing"], ["GET", "/students/existing"], ["GET", "/student-transfers"],
    ["DELETE", "/student-transfers/x"], ["GET", "/financial-departments"], ["GET", "/invoice"],
  ] as const) {
    await step(`20.3 Aboneh token ${method} ${path} -> 403`, 403, call(method, ORG + path, ab, method === "GET" ? undefined : {}));
  }
  for (const path of ["/subscription-requests", "/ride-offers", "/drivers/x/wallet"]) {
    await step(`20.4 School token GET ${path} -> 403`, 403, call("GET", ORG + path, sc));
  }
  await step("20.5 Aboneh role permissions", 200, call("GET", `${ORG}/role/permissions`, ab), (d) => {
    const names = d.map((p: Json) => p.name);
    return names.includes("subscription_requests") && !names.includes("financial_departments");
  });
  await step("20.6 Aboneh profile", 200, call("GET", `${ORG}/profile`, ab), (d) => d.id === aboneh.id);

  /** Vehicle (2 seats), driver, route with one stop. */
  async function fleet(token: string, label: string, digit: string) {
    const vehicle = await step(`${label} vehicle`, 201, call("POST", `${ORG}/vehicles`, token, {
      busNum: `${digit}${tail.slice(-3)}`, plateNum: `A${digit}-${ts}`, maxSeats: 2, licenseImage: image("v.png"), licenseExpiryDate: "2030-01-01", vehicleTypeId: vehicleType.id,
    }));
    const driver = await step(`${label} driver`, 201, call("POST", `${ORG}/drivers`, token, {
      name: `Omar ${digit}`, phone: `+201${digit}${tail}`, password: "123456", nationalId: `299010${digit}${tail.slice(-7)}`, licenseExpiryDate: "2030-01-01", licenseImage: image("d.png"),
    }));
    const point = await step(`${label} pickup point`, 201, call("POST", `${ORG}/pickup-points`, token, {
      pickupPointName: "Gate", pickupPointNameAr: "بوابة", address: "a", addressAr: "a", lat: 30.05, lng: 31.33, zoneId: zone.id,
    }));
    const route = await step(`${label} route`, 201, call("POST", `${ORG}/route`, token, {
      routeName: `R${digit} ${ts}`, routeNameAr: `خ${digit} ${ts}`, pickupPoints: [{ pickupPointId: point.id, order: 1 }],
    }));
    return { vehicle, driver, point, route };
  }
  const abFleet = await fleet(ab, "20.7 Aboneh", "3");
  const scFleet = await fleet(sc, "20.8 School", "4");
  const coordinator = await step("20.9 School coordinator", 201, call("POST", `${ORG}/coordinators`, sc, {
    name: "Coord", phone: `+2015${tail}`, password: "123456", nationalId: `2990105${tail.slice(-7)}`,
  }));
  const tripBody = (f: typeof abFleet, extra: object) => ({
    rideName: `Ride ${ts}`, rideNameAr: `رحلة ${ts}`, rideType: "morning", frequency: "once", startDate: today, startTime: "07:00",
    driverId: f.driver.id, vehicleId: f.vehicle.id, routeId: f.route.id, ...extra,
  });

  const students: Json[] = [];
  for (const name of ["Ahmed", "Mona", "Zed"]) {
    students.push(await step(`20.10 School student ${name}`, 201, call("POST", `${ORG}/students`, sc, { name, grade: "3", classroom: "A", zoneId: zone.id, parentNum: "+201500000001" })));
  }
  const [s1, , s3] = students;
  const parent = (await step("20.11 Parent signup", 201, call("POST", `${PAR}/signup`, undefined, {
    name: "Hassan", phone: `+2018${tail}`, password: "123456",
  }))).token;
  await step("20.11b Parent links the three children", 200, call("POST", `${PAR}/children`, parent, {
    students: students.map((s) => ({ studentCode: s.studentCode, studentImage: image("child.png") })),
  }), (d) => d.length === 3 && d.every((c: Json) => c.image));
  const childrenOf = (id: string) => (d: Json) => d.children.find((c: Json) => c.id === id).trips;

  await step("21.1 A driver with no trip is not listed", 200, call("GET", `${PAR}/aboneh`, parent), (d) => !d.some((x: Json) => x.driver.id === abFleet.driver.id));
  await step("20.12 Aboneh trip without price -> 400", 400, call("POST", `${ORG}/trips`, ab, tripBody(abFleet, { coordinatorId: null })));
  await step("20.13 School trip with price -> 400", 400, call("POST", `${ORG}/trips`, sc, tripBody(scFleet, { coordinatorId: coordinator.id, price: 5 })));
  const trip = await step("20.14 Aboneh trip, no coordinator", 201, call("POST", `${ORG}/trips`, ab, tripBody(abFleet, { coordinatorId: null, price: 500 })), (d) => d.price === 500 && d.coordinator === null);

  // ── §21 Subscriptions ────────────────────────────────────────────────────
  await step("21.2 The driver is listed with seats", 200, call("GET", `${PAR}/aboneh`, parent), (d) => {
    const x = d.find((i: Json) => i.driver.id === abFleet.driver.id);
    return x?.vehicle.availableSeats === 2 && x.driver.kind === "organization" && x.trips[0].price === 500 && x.trips[0].availableSeats === 2;
  });
  const subscribe = (studentId: string) => call("POST", `${PAR}/aboneh-subscriptions`, parent, { studentId, tripId: trip.id });
  const requests: Json[] = [];
  for (const s of students) requests.push(await step(`21.3 Request for ${s.name}`, 201, subscribe(s.id), (d) => d.status === "pending"));
  await step("21.4 Second request for the same trip -> 409", 409, subscribe(s1.id));
  await step("21.5 A child that is not linked -> 404", 404, subscribe("nope"));
  await step("20.15 Pending requests", 200, call("GET", `${ORG}/subscription-requests?status=pending`, ab), (d) => d.items.length === 3 && d.items[0].vehicle.availableSeats === 2);
  await step("20.16 Reject without a reason -> 400", 400, call("POST", `${ORG}/subscription-requests/${requests[0].id}/reject`, ab, {}));
  {
    // Three accepts at the same time on a vehicle with two seats.
    const results = await Promise.all(requests.map((r) => call("POST", `${ORG}/subscription-requests/${r.id}/accept`, ab)));
    const codes = results.map((r) => r.status).sort();
    report("20.17 Three accepts at once, two seats -> 200, 200, 409", codes.join() === "200,200,409", codes);
  }
  const all = await step("20.18 One request is still pending", 200, call("GET", `${ORG}/subscription-requests`, ab), (d) => d.items.filter((r: Json) => r.status === "pending").length === 1);
  const loser = all.items.find((r: Json) => r.status === "pending");
  const winners = all.items.filter((r: Json) => r.status === "accepted").map((r: Json) => r.student.id) as string[];
  await step("20.19 Accept twice -> 409", 409, call("POST", `${ORG}/subscription-requests/${all.items.find((r: Json) => r.status === "accepted").id}/accept`, ab));
  await step("20.20 Reject with a reason", 200, call("POST", `${ORG}/subscription-requests/${loser.id}/reject`, ab, { reason: "Full" }), (d) => d.status === "rejected" && d.rejectReason === "Full");
  await step("21.6 Full trip -> 409", 409, subscribe(loser.student.id));
  await step("20.21 GET /students: the two subscribers, no wallet", 200, call("GET", `${ORG}/students`, ab), (d) => d.items.length === 2 && !("walletBalance" in d.items[0]));
  await step("20.22 GET /students/{id} of a subscriber", 200, call("GET", `${ORG}/students/${winners[0]}`, ab));
  await step("20.23 GET /students/{id} of another student -> 404", 404, call("GET", `${ORG}/students/${loser.student.id}`, ab));
  await step("20.24 PUT trip: pickup points; an omitted subscriber stays", 200, call("PUT", `${ORG}/trips/${trip.id}`, ab, { students: [{ studentId: winners[0], pickupPointId: abFleet.point.id }] }),
    (d) => d.students.length === 2 && d.students.find((s: Json) => s.id === winners[0]).pickupPointId === abFleet.point.id);
  await step("20.25 PUT trip with a student who is not subscribed -> 400", 400, call("PUT", `${ORG}/trips/${trip.id}`, ab, { students: [{ studentId: loser.student.id }] }));
  await step("21.7 Parent subscriptions by status", 200, call("GET", `${PAR}/aboneh-subscriptions?status=accepted`, parent), (d) => d.length === 2);
  await step("21.8 Parent home shows the Aboneh trip", 200, call("GET", `${PAR}/home`, parent), (d) => childrenOf(winners[0]!)(d).length === 1 && childrenOf(loser.student.id)(d).length === 0);

  // The driver app works for subscribed students.
  const driver = (await step("20.26 Aboneh driver login", 200, call("POST", "/api/drivers/login", undefined, { phone: `+2013${tail}`, password: "123456" }))).token;
  const runs = await step("20.27 Driver trips", 200, call("GET", "/api/drivers/trips", driver), (d) => d.length === 1);
  const runId = runs[0].id;
  await step("20.28 Start", 200, call("POST", "/api/drivers/trip/start", driver, { tripId: runId }));
  await step("20.29 Parent gets driverComing", 200, call("GET", `${PAR}/notifications`, parent), (d) => d.items.some((n: Json) => n.alertType === "driverComing" && n.studentId === winners[0]));

  // ── §23 School trip while the child is on Aboneh ─────────────────────────
  const schoolTrip = await step("23.1 School adds the three students", 201, call("POST", `${ORG}/trips`, sc, tripBody(scFleet, {
    coordinatorId: coordinator.id, startDate: day(5), students: students.map((s) => ({ studentId: s.id, pickupPointId: scFleet.point.id })),
  })), (d) => {
    const status = new Map(d.students.map((s: Json) => [s.id, s.status]));
    return status.get(loser.student.id) === "seated" && winners.every((id) => status.get(id) === "pendingParent");
  });
  const schoolText = JSON.stringify((await call("GET", `${ORG}/trips/${schoolTrip.id}`, sc)).json);
  report("23.2 The school response never mentions the Aboneh", !/aboneh|City Ride|subscription/i.test(schoolText), schoolText);
  const bus = await step("23.3 Parent has two school bus requests", 200, call("GET", `${PAR}/school-bus-requests`, parent), (d) => d.length === 2 && d[0].organization.id === school.id && d[0].trip.date === day(5));
  await step("23.4 Parent got a schoolBusRequest notification", 200, call("GET", `${PAR}/notifications`, parent), (d) => d.items.filter((n: Json) => n.alertType === "schoolBusRequest" && n.referenceId).length === 2);
  await step("23.5 Accept while the Aboneh trip is in progress -> 409", 409, call("POST", `${PAR}/school-bus-requests/${bus[0].id}/accept`, parent));

  for (const [n, path, body] of [
    ["20.30 Arrive", "pickup-point/arrive", { pickupPointId: abFleet.point.id }],
    ["20.31 Boarding of a subscribed student", "pickup-point/boarding", { pickupPointId: abFleet.point.id, studentIds: [winners[0]] }],
    ["20.32 Complete", "pickup-point/complete", { pickupPointId: abFleet.point.id }],
    ["20.33 End", "end", {}],
  ] as const) {
    await step(n, 200, call("POST", `/api/drivers/trip/${path}`, driver, { tripId: runId, ...body }));
  }

  await step("23.6 Parent rejects one", 200, call("POST", `${PAR}/school-bus-requests/${bus[0].id}/reject`, parent), (d) => d.status === "rejected");
  await step("23.7 Decide twice -> 409", 409, call("POST", `${PAR}/school-bus-requests/${bus[0].id}/accept`, parent));
  await step("23.8 The school sees only the fixed reason", 200, call("GET", `${ORG}/trips/${schoolTrip.id}`, sc), (d) =>
    d.students.length === 2 &&
    JSON.stringify(d.removedStudents) === JSON.stringify([{ studentId: bus[0].student.id, status: "removed", reason: "The parent removed the student" }]));
  await step("23.9 Parent accepts the other", 200, call("POST", `${PAR}/school-bus-requests/${bus[1].id}/accept`, parent), (d) => d.status === "accepted");
  await step("23.10 That child is seated", 200, call("GET", `${ORG}/trips/${schoolTrip.id}`, sc), (d) => d.students.find((s: Json) => s.id === bus[1].student.id)?.status === "seated");
  await step("23.11 The Aboneh seat is free; the rejected child keeps theirs", 200, call("GET", `${ORG}/students`, ab), (d) => d.items.length === 1 && d.items[0].id === bus[0].student.id);

  // ── §22 Ride offers ──────────────────────────────────────────────────────
  const offerBody = {
    studentId: s3.id, pickup: { address: "Nasr City", lat: 30.05, lng: 31.33 }, destination: { address: "School", lat: 30.07, lng: 31.34 },
    suggestedPrice: 80, date: day(3), time: "07:15",
  };
  await step("22.1 A past date -> 400", 400, call("POST", `${PAR}/ride-offers`, parent, { ...offerBody, date: "2020-01-01" }));
  const offer = await step("22.2 Create an offer", 201, call("POST", `${PAR}/ride-offers`, parent, offerBody), (d) => d.status === "open");
  await step("22.3 The Aboneh sees it without the child", 200, call("GET", `${ORG}/ride-offers`, ab), (d) => {
    const o = d.items.find((i: Json) => i.id === offer.id);
    return o && !("student" in o) && o.myReply === null;
  });
  const replyBody = { price: 90, driverId: abFleet.driver.id, vehicleId: abFleet.vehicle.id, note: "Door to school" };
  await step("22.4 Another organization's driver -> 400", 400, call("POST", `${ORG}/ride-offers/${offer.id}/replies`, ab, { ...replyBody, driverId: scFleet.driver.id }));
  const reply = await step("22.5 Reply", 201, call("POST", `${ORG}/ride-offers/${offer.id}/replies`, ab, replyBody));
  await step("22.6 Second reply -> 409", 409, call("POST", `${ORG}/ride-offers/${offer.id}/replies`, ab, replyBody));
  await step("22.7 Parent sees the reply", 200, call("GET", `${PAR}/ride-offers/${offer.id}`, parent), (d) => d.replies.length === 1 && d.replies[0].from === "organization");
  await step("22.8 Accept the reply", 200, call("POST", `${PAR}/ride-offers/${offer.id}/replies/${reply.id}/accept`, parent), (d) => d.status === "accepted");
  await step("22.9 Accept again -> 409", 409, call("POST", `${PAR}/ride-offers/${offer.id}/replies/${reply.id}/accept`, parent));
  await step("22.10 An accepted subscription at the reply price", 200, call("GET", `${PAR}/aboneh-subscriptions?studentId=${s3.id}&status=accepted`, parent), (d) => d.some((s: Json) => s.trip === null && s.price === 90));

  // ── Driver wallet ────────────────────────────────────────────────────────
  const wallet = `${ORG}/drivers/${abFleet.driver.id}/wallet`;
  await step("20.34 Wallet starts at 0", 200, call("GET", wallet, ab), (d) => d.balance === 0);
  await step("20.35 Amount 0 -> 400", 400, call("POST", wallet, ab, { amount: 0 }));
  const key = { "Idempotency-Key": `wallet-${ts}` };
  await step("20.36 Add revenue", 201, call("POST", wallet, ab, { amount: 200.5, note: "Week revenue" }, key), (d) => d.balance === 200.5 && d.note === "Week revenue");
  await step("20.37 Same key is replayed, not added twice", 201, call("POST", wallet, ab, { amount: 200.5, note: "Week revenue" }, key), (d) => d.balance === 200.5);
  await step("20.38 Another organization's driver -> 404", 404, call("GET", `${ORG}/drivers/${scFleet.driver.id}/wallet`, ab));

  await step("19.15 Delete an Aboneh in use -> 409", 409, call("DELETE", `${SA}/aboneh/${aboneh.id}`, sa));
  const spare = await step("19.16 Create another Aboneh", 201, call("POST", `${SA}/aboneh`, sa, { ...identity(`spare-${ts}@kidsero.test`, "Spare"), billingModel: "fixed", fixedPeriod: "annual", fixedAmount: 100 }));
  await step("19.17 Delete it", 200, call("DELETE", `${SA}/aboneh/${spare.id}`, sa));

}

main()
  .catch((err) => {
    failed++;
    console.error("E2E aborted:", err instanceof Error ? err.message : err);
  })
  .finally(() => {
    console.log(`\nAboneh E2E: ${passed} passed, ${failed} failed.`);
    process.exitCode = failed > 0 ? 1 : 0;
  });
