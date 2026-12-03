import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { pickupPointsService } from "../../../src/modules/pickup-points/pickup-points.service";
import { pickupPointsRepository } from "../../../src/modules/pickup-points/pickup-points.repository";
import { routesService } from "../../../src/modules/routes/routes.service";
import { routesRepository } from "../../../src/modules/routes/routes.repository";

describe("Phase 7B: Pickup Points & Routes", () => {
  const origPpFindById = pickupPointsRepository.findById;
  const origPpFindZone = pickupPointsRepository.findZoneInOrgCity;
  const origPpIsInUse = pickupPointsRepository.isInUse;
  const origRtFindById = routesRepository.findById;
  const origRtFindPoints = routesRepository.findPickupPointsInOrg;
  const origRtCreate = routesRepository.create;
  const origRtUpdate = routesRepository.update;
  const origRtIsInUse = routesRepository.isInUse;

  afterEach(() => {
    pickupPointsRepository.findById = origPpFindById;
    pickupPointsRepository.findZoneInOrgCity = origPpFindZone;
    pickupPointsRepository.isInUse = origPpIsInUse;
    routesRepository.findById = origRtFindById;
    routesRepository.findPickupPointsInOrg = origRtFindPoints;
    routesRepository.create = origRtCreate;
    routesRepository.update = origRtUpdate;
    routesRepository.isInUse = origRtIsInUse;
  });

  it("enforces cross-org isolation with 404 for pickup points and routes", async () => {
    pickupPointsRepository.findById = (async () => null) as unknown as typeof pickupPointsRepository.findById;
    routesRepository.findById = (async () => null) as unknown as typeof routesRepository.findById;

    await assert.rejects(
      () => pickupPointsService.getById("org-1", "foreign-pp"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
    await assert.rejects(
      () => routesService.getById("org-1", "foreign-rt"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
  });

  it("rejects pickup point creation if zoneId is not in org's city (400)", async () => {
    pickupPointsRepository.findZoneInOrgCity = (async () => null) as unknown as typeof pickupPointsRepository.findZoneInOrgCity;

    await assert.rejects(
      () =>
        pickupPointsService.create("org-1", {
          pickupPointName: "Gate 3",
          address: "12 Street",
          lat: 30.05,
          lng: 31.33,
          zoneId: "other-city-zone",
        }),
      (err: unknown) =>
        err instanceof BadRequestError &&
        err.statusCode === 400 &&
        err.errors.some((e) => e.field === "zoneId")
    );
  });

  it("validates sequential order starting at 1 and sorts pickup points on create/update", async () => {
    routesRepository.findPickupPointsInOrg = async () => ["p1", "p2"];

    // Non-sequential order (starts at 2) -> 400
    await assert.rejects(
      () =>
        routesService.create("org-1", {
          routeName: "Route 1",
          pickupPoints: [
            { pickupPointId: "p1", order: 2 },
            { pickupPointId: "p2", order: 3 },
          ],
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // Out-of-order input [{p2, order: 2}, {p1, order: 1}] -> normalized and sorted [1, 2]
    let capturedOrder: number[] = [];
    routesRepository.create = (async (_orgId: string, data: { pickupPoints: Array<{ order: number; pickupPointId: string }> }) => {
      capturedOrder = data.pickupPoints.map((p) => p.order);
      return {
        id: "rt1",
        routeName: "Route 1",
        routeNameAr: null,
        routePickupPoints: data.pickupPoints.map((p) => ({
          order: p.order,
          pickupPoint: {
            id: p.pickupPointId,
            pickupPointName: `Point ${p.pickupPointId}`,
            pickupPointNameAr: null,
            lat: 30.05,
            lng: 31.33,
          },
        })),
      };
    }) as unknown as typeof routesRepository.create;

    const created = await routesService.create("org-1", {
      routeName: "Route 1",
      pickupPoints: [
        { pickupPointId: "p2", order: 2 },
        { pickupPointId: "p1", order: 1 },
      ],
    });
    assert.deepEqual(capturedOrder, [1, 2]);
    assert.equal(created.pickupPoints[0]?.pickupPointId, "p1");
    assert.equal(created.pickupPoints[1]?.pickupPointId, "p2");

    // Reordering on update (swapping p2->1, p1->2)
    routesRepository.findById = (async () => ({
      id: "rt1",
      routeName: "Route 1",
      routeNameAr: null,
      routePickupPoints: [],
    })) as unknown as typeof routesRepository.findById;

    routesRepository.update = (async (_orgId: string, _id: string, data: { pickupPoints?: Array<{ order: number; pickupPointId: string }> }) => ({
      id: "rt1",
      routeName: "Route 1",
      routeNameAr: null,
      routePickupPoints: (data.pickupPoints ?? []).map((p) => ({
        order: p.order,
        pickupPoint: {
          id: p.pickupPointId,
          pickupPointName: `Point ${p.pickupPointId}`,
          pickupPointNameAr: null,
          lat: 30.05,
          lng: 31.33,
        },
      })),
    })) as unknown as typeof routesRepository.update;

    const reordered = await routesService.update("org-1", "rt1", {
      pickupPoints: [
        { pickupPointId: "p1", order: 2 },
        { pickupPointId: "p2", order: 1 },
      ],
    });
    assert.equal(reordered.pickupPoints[0]?.pickupPointId, "p2");
    assert.equal(reordered.pickupPoints[0]?.order, 1);
  });

  it("returns 409 on delete when pickup point is used by a route or route is used by a trip", async () => {
    pickupPointsRepository.findById = (async () => ({ id: "p1" })) as unknown as typeof pickupPointsRepository.findById;
    pickupPointsRepository.isInUse = async () => true;

    await assert.rejects(
      () => pickupPointsService.remove("org-1", "p1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    routesRepository.findById = (async () => ({ id: "rt1" })) as unknown as typeof routesRepository.findById;
    routesRepository.isInUse = async () => true;

    await assert.rejects(
      () => routesService.remove("org-1", "rt1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });
});
