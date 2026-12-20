import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Prisma, TripStatus } from "@prisma/client";
import { AppError } from "../../../src/core/errors/app-error";
import { ExistingTrip, planTripUpdate } from "../../../src/modules/trips/trip-update-rules";
import { UpdateTripInput } from "../../../src/modules/trips/trips.schema";

const TODAY = "2026-12-10";

/** A limited daily trip from Dec 1 to Dec 5 whose runs have the given statuses. */
function trip(statuses: TripStatus[] = ["notStarted", "notStarted", "notStarted", "notStarted", "notStarted"], over: Partial<ExistingTrip> = {}): ExistingTrip {
  return {
    isCanceled: false,
    frequency: "repeat",
    repeatType: "limited",
    startDate: "2026-12-01",
    endDate: "2026-12-05",
    rideType: "morning",
    runs: statuses.map((status, i) => ({ id: `r${i + 1}`, date: `2026-12-0${i + 1}`, status, startedAt: null, endedAt: null })),
    ...over,
  } as ExistingTrip;
}

const plan = (existing: ExistingTrip, input: Partial<UpdateTripInput>) =>
  planTripUpdate(existing, input as UpdateTripInput, TODAY);

const rejects = (status: number, message: string) => (fn: () => unknown) =>
  assert.throws(fn, (err: unknown) => err instanceof AppError && err.statusCode === status && err.message === message);
const conflict = rejects(409, "Cannot change frequency, repeatType, startDate, or rideType when runs are inProgress or finished");

describe("Trip PUT rules (planTripUpdate)", () => {
  it("a canceled trip → 409", () => {
    rejects(409, "Canceled trip cannot be updated")(() => plan(trip(undefined, { isCanceled: true }), { rideName: "x" }));
  });

  it("with a started or finished run, frequency / repeatType / startDate / rideType cannot change (same value is fine)", () => {
    for (const locked of [["finished"], ["inProgress"]] as TripStatus[][]) {
      const t = trip([...locked, "notStarted", "notStarted"]);
      conflict(() => plan(t, { frequency: "once" }));
      conflict(() => plan(t, { repeatType: "unlimited" }));
      conflict(() => plan(t, { startDate: "2026-12-02" }));
      conflict(() => plan(t, { rideType: "afternoon" }));
      assert.doesNotThrow(() => plan(t, { rideType: "morning", startDate: "2026-12-01", repeatType: "limited" }));
    }
  });

  it("endDate before the last started/finished run → 409; on that day it is allowed", () => {
    const t = trip(["finished", "finished", "inProgress", "notStarted", "notStarted"]);
    rejects(409, "Cannot move endDate before an inProgress or finished run")(() => plan(t, { endDate: "2026-12-02" }));
    assert.equal(plan(t, { endDate: "2026-12-03" }).cancelNotStartedAfterDate, "2026-12-03");
  });

  it("an invalid schedule is a 400 (checked on the merged values)", () => {
    assert.throws(() => plan(trip(), { endDate: "2026-11-30" }), (e: unknown) => e instanceof AppError && e.statusCode === 400 && e.errors[0]?.field === "endDate");
    assert.throws(() => plan(trip(), { frequency: "once", endDate: "2026-12-05" }), (e: unknown) => e instanceof AppError && e.statusCode === 400);
  });

  it("endDate earlier: notStarted runs after it are canceled, nothing is created", () => {
    const p = plan(trip(["finished", "notStarted", "notStarted", "notStarted", "notStarted"]), { endDate: "2026-12-03" });
    assert.deepEqual(
      [p.cancelAllNotStarted, p.cancelNotStartedAfterDate, p.newRunDates, p.tripData],
      [false, "2026-12-03", undefined, { endDate: "2026-12-03" }]
    );
  });

  it("endDate later: only the dates after the last existing run are created", () => {
    const p = plan(trip(["finished", "notStarted", "notStarted", "notStarted", "notStarted"]), { endDate: "2026-12-08" });
    assert.deepEqual(
      [p.cancelAllNotStarted, p.cancelNotStartedAfterDate, p.newRunDates],
      [false, undefined, ["2026-12-06", "2026-12-07", "2026-12-08"]]
    );
  });

  it("the same endDate changes no runs", () => {
    const p = plan(trip(), { endDate: "2026-12-05" });
    assert.deepEqual([p.cancelAllNotStarted, p.cancelNotStartedAfterDate, p.newRunDates], [false, undefined, undefined]);
  });

  it("schedule change with no started run: every notStarted run is canceled and the new schedule is generated", () => {
    const p = plan(trip(), { startDate: "2026-12-03", endDate: "2026-12-04" });
    assert.deepEqual([p.cancelAllNotStarted, p.newRunDates], [true, ["2026-12-03", "2026-12-04"]]);
    assert.deepEqual(p.tripData, { startDate: "2026-12-03", endDate: "2026-12-04" });
  });

  it("switching to once clears repeatType and endDate and keeps one run on startDate", () => {
    const p = plan(trip(), { frequency: "once" });
    assert.deepEqual(p.tripData, { frequency: "once", repeatType: null, endDate: null });
    assert.deepEqual([p.cancelAllNotStarted, p.newRunDates], [true, ["2026-12-01"]]);
  });

  it("switching to unlimited clears endDate and generates runs up to today", () => {
    const p = plan(trip(), { repeatType: "unlimited" });
    assert.deepEqual(p.tripData, { repeatType: "unlimited", endDate: null });
    assert.equal(p.newRunDates?.length, 10);
    assert.deepEqual([p.newRunDates?.[0], p.newRunDates?.at(-1)], ["2026-12-01", TODAY]);
  });

  it("driver, vehicle, route, time, names and price only touch the trip row (no run cancel or create)", () => {
    const t = trip(["finished", "inProgress", "notStarted", "notStarted", "notStarted"]);
    const p = plan(t, {
      rideName: "Morning A", rideNameAr: "صباحي", startTime: "07:30", driverId: "d2", coordinatorId: null,
      vehicleId: "v2", routeId: "rt2", price: 120.5,
    });
    assert.deepEqual([p.cancelAllNotStarted, p.cancelNotStartedAfterDate, p.newRunDates], [false, undefined, undefined]);
    const { price, ...rest } = p.tripData;
    assert.deepEqual(rest, {
      rideName: "Morning A", rideNameAr: "صباحي", startTime: "07:30", driverId: "d2", coordinatorId: null, vehicleId: "v2", routeId: "rt2",
    });
    assert.ok(price instanceof Prisma.Decimal && price.toFixed(2) === "120.50");
  });
});
