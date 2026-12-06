import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { parentHomeQuerySchema } from "../../../src/modules/parents/parents.schema";
import { parentsRepository } from "../../../src/modules/parents/parents.repository";
import { parentsService } from "../../../src/modules/parents/parents.service";

describe("Parent Home (getHome + date query)", () => {
  const origFindChildren = parentsRepository.findChildren;
  const origEnsureTodayRuns = parentsRepository.ensureTodayRuns;
  const origFindRuns = parentsRepository.findTodayRunsForStudent;

  afterEach(() => {
    parentsRepository.findChildren = origFindChildren;
    parentsRepository.ensureTodayRuns = origEnsureTodayRuns;
    parentsRepository.findTodayRunsForStudent = origFindRuns;
  });

  it("validates optional date query param (YYYY-MM-DD)", () => {
    assert.deepEqual(parentHomeQuerySchema.parse({}), {});
    assert.deepEqual(parentHomeQuerySchema.parse({ date: "2026-12-05" }), {
      date: "2026-12-05",
    });
    assert.throws(() => parentHomeQuerySchema.parse({ date: "05-12-2026" }));
  });

  it("returns all runs when date is omitted and filters by date when provided", async () => {
    parentsRepository.findChildren = (async () => [
      {
        id: "stu-1",
        name: "Ahmed",
        studentCode: "STU-0001",
        studentImage: null,
        organizationId: "org-1",
      },
    ]) as unknown as typeof parentsRepository.findChildren;

    const ensuredDates: string[] = [];
    parentsRepository.ensureTodayRuns = (async (_orgId: string, _ids: string[], d: string) => {
      ensuredDates.push(d);
    }) as unknown as typeof parentsRepository.ensureTodayRuns;

    const queriedDates: Array<string | undefined> = [];
    parentsRepository.findTodayRunsForStudent = (async (
      _orgId: string,
      _studentId: string,
      date?: string
    ) => {
      queriedDates.push(date);
      const allRuns = [
        {
          id: "run-1",
          date: "2026-12-04",
          status: "inProgress",
          pickupPoints: [
            {
              pickupPointId: "pp-1",
              order: 1,
              status: "approaching",
              arrivedAt: null,
              completedAt: null,
              pickupPoint: { pickupPointName: "Gate 1", pickupPointNameAr: null },
            },
          ],
          trip: {
            rideName: "Morning",
            rideNameAr: null,
            rideType: "morning",
            startTime: "07:00",
            students: [{ pickupPointId: "pp-1" }],
            route: { routePickupPoints: [] },
          },
        },
        {
          id: "run-2",
          date: "2026-12-05",
          status: "notStarted",
          pickupPoints: [],
          trip: {
            rideName: "Morning",
            rideNameAr: null,
            rideType: "morning",
            startTime: "07:00",
            students: [{ pickupPointId: "pp-1" }],
            route: {
              routePickupPoints: [
                {
                  pickupPointId: "pp-1",
                  order: 1,
                  pickupPoint: { pickupPointName: "Gate 1", pickupPointNameAr: null },
                },
              ],
            },
          },
        },
      ];
      return date ? allRuns.filter((r) => r.date === date) : allRuns;
    }) as unknown as typeof parentsRepository.findTodayRunsForStudent;

    // Without date -> returns all runs
    const allRes = await parentsService.getHome("parent-1");
    assert.equal(queriedDates[0], undefined);
    assert.equal(allRes.children[0]?.trips.length, 2);
    assert.equal(allRes.children[0]?.trips[0]?.currentPickupPointId, "pp-1");

    // With date -> filters by that date and ensures unlimited runs for that date
    const filteredRes = await parentsService.getHome("parent-1", { date: "2026-12-04" });
    assert.equal(ensuredDates[1], "2026-12-04");
    assert.equal(queriedDates[1], "2026-12-04");
    assert.equal(filteredRes.children[0]?.trips.length, 1);
    assert.equal(filteredRes.children[0]?.trips[0]?.id, "run-1");
  });
});
