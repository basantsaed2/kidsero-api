import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../../../src/config/constants";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../src/core/errors/app-error";
import { settingsService } from "../../../src/modules/settings/settings.service";
import { settingsRepository } from "../../../src/modules/settings/settings.repository";
import { zonesService } from "../../../src/modules/zones/zones.service";
import { zonesRepository } from "../../../src/modules/zones/zones.repository";

describe("Phase 5: Settings singleton & Zone validation/scoping", () => {
  const origSettingsFind = settingsRepository.findSingleton;
  const origSettingsUpdate = settingsRepository.update;
  const origZonesCityExists = zonesRepository.cityExists;
  const origZonesFindMany = zonesRepository.findMany;
  const origZonesFindById = zonesRepository.findById;
  const origZonesFindOrgCity = zonesRepository.findOrgCityId;

  afterEach(() => {
    settingsRepository.findSingleton = origSettingsFind;
    settingsRepository.update = origSettingsUpdate;
    zonesRepository.cityExists = origZonesCityExists;
    zonesRepository.findMany = origZonesFindMany;
    zonesRepository.findById = origZonesFindById;
    zonesRepository.findOrgCityId = origZonesFindOrgCity;
  });

  it("settings POST returns 409 when singleton already exists, and DELETE resets to DEFAULT_SETTINGS keeping row", async () => {
    settingsRepository.findSingleton = (async () => ({
      id: "set-1",
      cuttingDate: "2027-01-01",
      dueDuration: 15,
      collectDate: "2027-01-05",
    })) as unknown as typeof settingsRepository.findSingleton;

    await assert.rejects(
      () =>
        settingsService.create({
          cuttingDate: "2027-02-01",
          dueDuration: 10,
          collectDate: "2027-02-05",
        }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    let resetPayload: Record<string, unknown> | undefined;
    settingsRepository.update = (async (_id: string, data: Record<string, unknown>) => {
      resetPayload = data;
      return { id: "set-1", ...data };
    }) as unknown as typeof settingsRepository.update;

    const result = await settingsService.reset();
    assert.deepEqual(result, {});
    assert.deepEqual(resetPayload, DEFAULT_SETTINGS);
  });

  it("validates circle and polygon geometry rules (400 on invalid combinations)", async () => {
    zonesRepository.cityExists = (async () => ({ id: "c1" })) as unknown as typeof zonesRepository.cityExists;

    // Circle with non-null points -> 400
    await assert.rejects(
      () =>
        zonesService.create({
          name: "Z1",
          nameAr: "م1",
          cityId: "c1",
          zoneType: "circle",
          centerOfCoverageArea: { lat: 30.05, lng: 31.33 },
          coverageAreaRadius: 1000,
          points: [{ lat: 30, lng: 31 }],
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // Polygon with < 3 points -> 400
    await assert.rejects(
      () =>
        zonesService.create({
          name: "Z2",
          nameAr: "م2",
          cityId: "c1",
          zoneType: "polygon",
          centerOfCoverageArea: null,
          coverageAreaRadius: null,
          points: [
            { lat: 30, lng: 31 },
            { lat: 30.1, lng: 31.1 },
          ],
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );

    // Polygon with non-null circle fields -> 400
    await assert.rejects(
      () =>
        zonesService.create({
          name: "Z3",
          nameAr: "م3",
          cityId: "c1",
          zoneType: "polygon",
          centerOfCoverageArea: { lat: 30, lng: 31 },
          coverageAreaRadius: null,
          points: [
            { lat: 30, lng: 31 },
            { lat: 30.1, lng: 31.1 },
            { lat: 30.2, lng: 31.2 },
          ],
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );
  });

  it("scopes organization zone list, getById, and update to the org's own city", async () => {
    zonesRepository.findOrgCityId = (async () => ({ cityId: "city-cairo" })) as unknown as typeof zonesRepository.findOrgCityId;

    let capturedCityId: string | undefined;
    zonesRepository.findMany = (async (opts: { cityId?: string }) => {
      capturedCityId = opts.cityId;
      return { items: [], total: 0 };
    }) as unknown as typeof zonesRepository.findMany;

    await zonesService.list("org-1", { cityId: "city-alex" });
    assert.equal(capturedCityId, "city-cairo");

    zonesRepository.findById = (async () => ({
      id: "z-alex",
      name: "Alex Zone",
      nameAr: "منطقة",
      cityId: "city-alex",
      zoneType: "circle",
      centerOfCoverageArea: { lat: 31.2, lng: 29.9 },
      coverageAreaRadius: 1500,
      points: null,
      city: { name: "Alexandria", nameAr: "الإسكندرية" },
    })) as unknown as typeof zonesRepository.findById;

    await assert.rejects(
      () => zonesService.getById("org-1", "z-alex"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );

    zonesRepository.findById = (async () => ({
      id: "z-cairo",
      name: "Cairo Zone",
      nameAr: "منطقة",
      cityId: "city-cairo",
      zoneType: "circle",
      centerOfCoverageArea: { lat: 30.0, lng: 31.2 },
      coverageAreaRadius: 1500,
      points: null,
      city: { name: "Cairo", nameAr: "القاهرة" },
    })) as unknown as typeof zonesRepository.findById;

    await assert.rejects(
      () => zonesService.update("org-1", "z-cairo", { cityId: "city-alex" }),
      (err: unknown) => err instanceof ForbiddenError && err.statusCode === 403
    );
  });
});
