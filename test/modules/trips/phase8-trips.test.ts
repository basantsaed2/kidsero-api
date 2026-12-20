import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { computeInitialRunDates, deriveTripStatus, validateScheduleRules } from "../../../src/modules/trips/trip-schedule";
import { tripsService } from "../../../src/modules/trips/trips.service";
import { tripsRepository } from "../../../src/modules/trips/trips.repository";

describe("Phase 8: Trips & Trip Runs", () => {
  const origFindById = tripsRepository.findById;
  const origCancelTrip = tripsRepository.cancelTrip;

  afterEach(() => {
    tripsRepository.findById = origFindById;
    tripsRepository.cancelTrip = origCancelTrip;
  });

  it("validates conditional frequency and repeatType rules (400)", () => {
    // once + repeatType -> 400
    assert.throws(
      () =>
        validateScheduleRules({
          frequency: "once",
          repeatType: "limited",
          startDate: "2026-12-01",
          endDate: null,
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // once + endDate -> 400
    assert.throws(
      () =>
        validateScheduleRules({
          frequency: "once",
          repeatType: null,
          startDate: "2026-12-01",
          endDate: "2026-12-05",
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // repeat without repeatType -> 400
    assert.throws(
      () =>
        validateScheduleRules({
          frequency: "repeat",
          repeatType: null,
          startDate: "2026-12-01",
          endDate: null,
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // repeat + limited without endDate -> 400
    assert.throws(
      () =>
        validateScheduleRules({
          frequency: "repeat",
          repeatType: "limited",
          startDate: "2026-12-01",
          endDate: null,
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // repeat + unlimited with endDate -> 400
    assert.throws(
      () =>
        validateScheduleRules({
          frequency: "repeat",
          repeatType: "unlimited",
          startDate: "2026-12-01",
          endDate: "2026-12-10",
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );
  });

  it("generates run dates for once, limited repeat, and unlimited repeat", () => {
    assert.deepEqual(
      computeInitialRunDates("once", null, "2026-12-01", null, "2026-11-27"),
      ["2026-12-01"]
    );

    assert.deepEqual(
      computeInitialRunDates("repeat", "limited", "2026-12-01", "2026-12-03", "2026-11-27"),
      ["2026-12-01", "2026-12-02", "2026-12-03"]
    );

    // Unlimited starting in past -> generates up to today
    assert.deepEqual(
      computeInitialRunDates("repeat", "unlimited", "2026-11-25", null, "2026-11-27"),
      ["2026-11-25", "2026-11-26", "2026-11-27"]
    );

    // Unlimited starting in future -> generates startDate only
    assert.deepEqual(
      computeInitialRunDates("repeat", "unlimited", "2026-12-05", null, "2026-11-27"),
      ["2026-12-05"]
    );
  });

  it("derives trip status correctly from schedule and runs", () => {
    assert.equal(
      deriveTripStatus({ isCanceled: true, frequency: "once", runs: [{ date: "2026-12-01", status: "notStarted" }] }, "2026-12-01"),
      "canceled"
    );

    assert.equal(
      deriveTripStatus({ isCanceled: false, frequency: "once", runs: [{ date: "2026-12-01", status: "finished" }] }, "2026-12-01"),
      "finished"
    );

    // Repeating: today's run wins over future runs
    assert.equal(
      deriveTripStatus(
        {
          isCanceled: false,
          frequency: "repeat",
          runs: [
            { date: "2026-11-26", status: "finished" },
            { date: "2026-11-27", status: "inProgress" },
            { date: "2026-11-28", status: "notStarted" },
          ],
        },
        "2026-11-27"
      ),
      "inProgress"
    );

    // Repeating: no run today -> next upcoming run
    assert.equal(
      deriveTripStatus(
        {
          isCanceled: false,
          frequency: "repeat",
          runs: [
            { date: "2026-12-01", status: "notStarted" },
            { date: "2026-12-02", status: "notStarted" },
          ],
        },
        "2026-11-27"
      ),
      "notStarted"
    );
  });

  it("returns 409 on deleting an inProgress trip, and cancels non-active trips", async () => {
    tripsRepository.findById = (async () => ({
      id: "t1",
      runs: [{ id: "r1", date: "2026-11-27", status: "inProgress" }],
    })) as unknown as typeof tripsRepository.findById;

    await assert.rejects(
      () => tripsService.remove("org-1", "t1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    let canceledCalled = false;
    tripsRepository.findById = (async () => ({
      id: "t2",
      runs: [{ id: "r2", date: "2026-12-01", status: "notStarted" }],
    })) as unknown as typeof tripsRepository.findById;
    tripsRepository.cancelTrip = async () => {
      canceledCalled = true;
    };

    const res = await tripsService.remove("org-1", "t2");
    assert.deepEqual(res, {});
    assert.equal(canceledCalled, true);
  });

  it("enforces PUT hardening when runs are inProgress or finished (409)", async () => {
    tripsRepository.findById = (async () => ({
      id: "t1",
      isCanceled: false,
      frequency: "repeat",
      repeatType: "limited",
      startDate: "2026-11-25",
      endDate: "2026-11-30",
      rideType: "morning",
      driver: { id: "d1", name: "Omar" },
      coordinator: null,
      runs: [
        { id: "r1", date: "2026-11-25", status: "finished" },
        { id: "r2", date: "2026-11-26", status: "inProgress" },
        { id: "r3", date: "2026-11-27", status: "notStarted" },
      ],
    })) as unknown as typeof tripsRepository.findById;

    await assert.rejects(
      () => tripsService.update("org-1", "t1", { frequency: "once" }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    await assert.rejects(
      () => tripsService.update("org-1", "t1", { endDate: "2026-11-25" }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("enforces cross-org isolation with 404", async () => {
    tripsRepository.findById = (async () => null) as unknown as typeof tripsRepository.findById;

    await assert.rejects(
      () => tripsService.getById("org-1", "foreign-trip"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
  });
});
