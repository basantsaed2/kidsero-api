import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { getTodayDate } from "../../../src/modules/trips/trip-dates";
import { driverAppService } from "../../../src/modules/drivers/driver-app.service";
import { driverAppRepository } from "../../../src/modules/drivers/driver-app.repository";

describe("Phase 9: Driver App", () => {
  const origFindUnlimited = driverAppRepository.findUnlimitedTripsForUser;
  const origCreateRuns = driverAppRepository.createRunsIdempotent;
  const origFindActive = driverAppRepository.findActiveRunsForUser;
  const origFindDetail = driverAppRepository.findRunDetailForUser;
  const origFindBasic = driverAppRepository.findRunBasicForUser;
  const origFindInProgress = driverAppRepository.findUserInProgressRun;
  const origStartTx = driverAppRepository.startRunTransaction;
  const origEndTx = driverAppRepository.endRunTransaction;
  const origFindHistory = driverAppRepository.findHistoryRunsForUser;

  afterEach(() => {
    driverAppRepository.findUnlimitedTripsForUser = origFindUnlimited;
    driverAppRepository.createRunsIdempotent = origCreateRuns;
    driverAppRepository.findActiveRunsForUser = origFindActive;
    driverAppRepository.findRunDetailForUser = origFindDetail;
    driverAppRepository.findRunBasicForUser = origFindBasic;
    driverAppRepository.findUserInProgressRun = origFindInProgress;
    driverAppRepository.startRunTransaction = origStartTx;
    driverAppRepository.endRunTransaction = origEndTx;
    driverAppRepository.findHistoryRunsForUser = origFindHistory;
  });

  it("lazily generates today's run for unlimited-repeat trips and returns only user's runs", async () => {
    const today = getTodayDate();
    driverAppRepository.findUnlimitedTripsForUser = (async () => [
      {
        id: "t-unlim",
        startDate: today,
        driverId: "drv-1",
        coordinatorId: "co-1",
        runs: [],
      },
    ]) as unknown as typeof driverAppRepository.findUnlimitedTripsForUser;

    let createdRows: Array<{ tripId: string; date: string }> = [];
    driverAppRepository.createRunsIdempotent = (async (
      _orgId: string,
      rows: Array<{ tripId: string; date: string }>
    ) => {
      createdRows = rows;
      return { count: rows.length };
    }) as unknown as typeof driverAppRepository.createRunsIdempotent;

    driverAppRepository.findActiveRunsForUser = (async () => [
      {
        id: "run-1",
        date: today,
        status: "notStarted",
        trip: {
          rideName: "Morning Route",
          rideNameAr: null,
          rideType: "morning",
          startTime: "07:00",
          route: { routeName: "Route 1", routeNameAr: null },
          vehicle: { busNum: "12", plateNum: "ABC123" },
          _count: { students: 5 },
        },
      },
    ]) as unknown as typeof driverAppRepository.findActiveRunsForUser;

    const trips = await driverAppService.listTrips("org-1", "co-1", {});
    assert.equal(createdRows.length, 1);
    assert.deepEqual(createdRows[0]?.date, today);
    assert.equal(trips.length, 1);
    assert.equal(trips[0]?.id, "run-1");
    assert.equal(trips[0]?.studentsCount, 5);
  });

  it("enforces start/end state machine and 409 rules", async () => {
    // 1. Start fails with 409 if not notStarted
    driverAppRepository.findRunBasicForUser = (async () => ({
      id: "run-1",
      status: "finished",
    })) as unknown as typeof driverAppRepository.findRunBasicForUser;

    await assert.rejects(
      () => driverAppService.startTrip("org-1", "drv-1", "run-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // 2. Start fails with 409 if user already has another inProgress run
    driverAppRepository.findRunBasicForUser = (async () => ({
      id: "run-1",
      status: "notStarted",
    })) as unknown as typeof driverAppRepository.findRunBasicForUser;
    driverAppRepository.findUserInProgressRun = (async () => ({
      id: "run-other",
    })) as unknown as typeof driverAppRepository.findUserInProgressRun;

    await assert.rejects(
      () => driverAppService.startTrip("org-1", "drv-1", "run-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // 3. Start fails with 409 if conditional update count === 0 (concurrent start)
    driverAppRepository.findUserInProgressRun = (async () => null) as unknown as typeof driverAppRepository.findUserInProgressRun;
    driverAppRepository.startRunTransaction = async () => ({
      started: false,
      currentPickupPointId: null,
    });

    await assert.rejects(
      () => driverAppService.startTrip("org-1", "drv-1", "run-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // 4. Successful start -> inProgress
    driverAppRepository.startRunTransaction = async () => ({
      started: true,
      currentPickupPointId: "pp-1",
    });
    const started = await driverAppService.startTrip("org-1", "drv-1", "run-1");
    assert.equal(started.status, "inProgress");
    assert.equal(started.currentPickupPointId, "pp-1");
    assert.ok(started.startedAt);

    // 5. End fails with 409 if not inProgress
    driverAppRepository.findRunBasicForUser = (async () => ({
      id: "run-1",
      status: "notStarted",
    })) as unknown as typeof driverAppRepository.findRunBasicForUser;

    await assert.rejects(
      () => driverAppService.endTrip("org-1", "drv-1", "run-1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    // 6. Successful end -> finished
    driverAppRepository.findRunBasicForUser = (async () => ({
      id: "run-1",
      status: "inProgress",
    })) as unknown as typeof driverAppRepository.findRunBasicForUser;
    driverAppRepository.endRunTransaction = async () => 1;

    const ended = await driverAppService.endTrip("org-1", "drv-1", "run-1");
    assert.equal(ended.status, "finished");
    assert.ok(ended.endedAt);
  });

  it("returns paginated history newest first", async () => {
    driverAppRepository.findHistoryRunsForUser = (async () => ({
      items: [
        {
          id: "run-new",
          date: "2026-11-27",
          status: "finished",
          startedAt: new Date("2026-11-27T05:00:00Z"),
          endedAt: new Date("2026-11-27T06:00:00Z"),
          trip: {
            rideName: "Morning",
            rideNameAr: null,
            rideType: "morning",
            _count: { students: 10 },
          },
        },
        {
          id: "run-old",
          date: "2026-11-25",
          status: "canceled",
          startedAt: null,
          endedAt: null,
          trip: {
            rideName: "Morning",
            rideNameAr: null,
            rideType: "morning",
            _count: { students: 10 },
          },
        },
      ],
      total: 2,
    })) as unknown as typeof driverAppRepository.findHistoryRunsForUser;

    const res = await driverAppService.getHistory("org-1", "drv-1", { page: 1, limit: 20 });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0]?.id, "run-new");
    assert.equal(res.items[1]?.id, "run-old");
    assert.equal(res.pagination.total, 2);
  });

  it("enforces cross-user and cross-org isolation with 404", async () => {
    driverAppRepository.findRunDetailForUser = (async () => null) as unknown as typeof driverAppRepository.findRunDetailForUser;

    await assert.rejects(
      () => driverAppService.getTripDetail("org-1", "drv-1", "other-run"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
  });
});
