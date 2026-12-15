import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { ConflictError } from "../../../src/core/errors/app-error";
import { getTodayDate } from "../../../src/modules/trips/trip-dates";
import {
  calculateInvoiceCash,
  formatInvoiceNum,
  invoicesService,
  parseNextInvoiceSequence,
} from "../../../src/modules/invoices/invoices.service";
import { invoicesRepository } from "../../../src/modules/invoices/invoices.repository";
import { dashboardService } from "../../../src/modules/dashboard/dashboard.service";
import { dashboardRepository } from "../../../src/modules/dashboard/dashboard.repository";

describe("Phase 10: Dashboards & Invoices", () => {
  const origFindOrgWithPlan = invoicesRepository.findOrgWithPlan;
  const origCountBillables = invoicesRepository.countOrgBillables;
  const origFindLatestNum = invoicesRepository.findLatestInvoiceNum;
  const origCreateInv = invoicesRepository.create;
  const origFindManyInv = invoicesRepository.findManyForOrg;
  const origSaStats = dashboardRepository.getSuperAdminStats;
  const origOrgStats = dashboardRepository.getOrganizationStats;

  afterEach(() => {
    invoicesRepository.findOrgWithPlan = origFindOrgWithPlan;
    invoicesRepository.countOrgBillables = origCountBillables;
    invoicesRepository.findLatestInvoiceNum = origFindLatestNum;
    invoicesRepository.create = origCreateInv;
    invoicesRepository.findManyForOrg = origFindManyInv;
    dashboardRepository.getSuperAdminStats = origSaStats;
    dashboardRepository.getOrganizationStats = origOrgStats;
  });

  it("calculates invoice cash with free limits and zero edge cases", () => {
    // 120 students (20 free) * 10.5 = 1050; 6 vehicles (1 free) * 100 = 500 -> 1550
    assert.equal(
      calculateInvoiceCash({
        studentCount: 120,
        vehicleCount: 6,
        freeStudentLimit: 20,
        freeVehicleLimit: 1,
        pricePerStudent: 10.5,
        pricePerVehicle: 100,
      }),
      1550
    );

    // Below free limits -> 0
    assert.equal(
      calculateInvoiceCash({
        studentCount: 10,
        vehicleCount: 1,
        freeStudentLimit: 20,
        freeVehicleLimit: 1,
        pricePerStudent: 10.5,
        pricePerVehicle: 100,
      }),
      0
    );
  });

  it("returns 409 when generating an invoice for an organization with no plan", async () => {
    invoicesRepository.findOrgWithPlan = (async () => ({
      id: "org-1",
      name: "School",
      nameAr: "مدرسة",
      planId: null,
      plan: null,
    })) as unknown as typeof invoicesRepository.findOrgWithPlan;

    await assert.rejects(
      () =>
        invoicesService.generateForOrg("org-1", {
          startDate: "2026-10-01",
          endDate: "2026-10-31",
        }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("snapshots counts and plan prices into invoice and retries on P2002 invoiceNum collision", async () => {
    assert.equal(formatInvoiceNum("2026", 1), "INV-2026-0001");
    assert.equal(parseNextInvoiceSequence("INV-2026-0009", "2026"), 10);

    invoicesRepository.findOrgWithPlan = (async () => ({
      id: "org-1",
      name: "Future School",
      nameAr: "مدرسة المستقبل",
      planId: "plan-1",
      plan: {
        id: "plan-1",
        pricePerStudent: 10,
        pricePerVehicle: 100,
        freeStudentLimit: 20,
        freeVehicleLimit: 1,
      },
    })) as unknown as typeof invoicesRepository.findOrgWithPlan;
    invoicesRepository.countOrgBillables = async () => ({ studentCount: 50, vehicleCount: 3 });
    invoicesRepository.findLatestInvoiceNum = async () => "INV-2026-0004";

    let attempts = 0;
    let capturedSnapshot: Record<string, unknown> | undefined;
    invoicesRepository.create = (async (_orgId: string, data: Record<string, unknown>) => {
      attempts++;
      if (attempts === 1) {
        throw new Prisma.PrismaClientKnownRequestError("Unique", {
          code: "P2002",
          clientVersion: "7.10.1",
        });
      }
      capturedSnapshot = data;
      return {
        invoiceNum: data.invoiceNum,
        startDate: data.startDate,
        endDate: data.endDate,
        paidStatus: "unpaid",
        totalStudents: data.totalStudents,
        totalVehicles: data.totalVehicles,
        cash: data.cash,
        remainingCash: data.remainingCash,
        note: data.note,
        organization: { name: "Future School", nameAr: "مدرسة المستقبل" },
      };
    }) as unknown as typeof invoicesRepository.create;

    const inv = await invoicesService.generateForOrg("org-1", {
      startDate: "2026-10-01",
      endDate: "2026-10-31",
    }, "Paid in two transfers.");

    assert.equal(attempts, 2);
    assert.equal(inv.note, "Paid in two transfers.");
    assert.equal(inv.invoiceNum, "INV-2026-0006");
    // (50-20)*10 + (3-1)*100 = 300 + 200 = 500
    assert.equal(inv.cash, 500);
    assert.equal(inv.remainingCash, 500);
    assert.equal(capturedSnapshot?.pricePerStudent, 10);
    assert.equal(capturedSnapshot?.freeStudentLimit, 20);
  });

  it("scopes organization invoice listing to the token's organizationId", async () => {
    invoicesRepository.findOrgWithPlan = (async (orgId: string) => ({
      id: orgId,
      name: "My School",
      nameAr: "مدرستي",
    })) as unknown as typeof invoicesRepository.findOrgWithPlan;

    let queriedOrgId: string | undefined;
    invoicesRepository.findManyForOrg = (async (orgId: string) => {
      queriedOrgId = orgId;
      return [];
    }) as unknown as typeof invoicesRepository.findManyForOrg;

    await invoicesService.listForOrg("org-token-99", {});
    assert.equal(queriedOrgId, "org-token-99");
  });

  it("returns Super Admin and Organization dashboards with derived tripsByStatus", async () => {
    dashboardRepository.getSuperAdminStats = (async () => ({
      organizationNum: 5,
      vehicleNum: 10,
      driverNum: 25,
      userNum: 300,
      cities: [{ id: "c1", name: "Cairo", nameAr: "القاهرة", _count: { organizations: 5 } }],
    })) as unknown as typeof dashboardRepository.getSuperAdminStats;

    const saDash = await dashboardService.getSuperAdminDashboard({});
    assert.equal(saDash.summary.organizationNum, 5);
    assert.equal(saDash.summary.cities[0]?.cityId, "c1");

    const today = getTodayDate();
    dashboardRepository.getOrganizationStats = (async () => ({
      vehiclesNum: 10,
      driversNum: 12,
      coordinatorsNum: 8,
      studentsNum: 300,
      routesNum: 6,
      trips: [
        {
          id: "t1",
          rideType: "morning",
          frequency: "once",
          isCanceled: false,
          runs: [{ date: today, status: "inProgress" }],
        },
        {
          id: "t2",
          rideType: "afternoon",
          frequency: "once",
          isCanceled: false,
          runs: [{ date: today, status: "finished" }],
        },
        {
          id: "t3",
          rideType: "morning",
          frequency: "once",
          isCanceled: true,
          runs: [{ date: today, status: "canceled" }],
        },
      ],
    })) as unknown as typeof dashboardRepository.getOrganizationStats;

    const orgDash = await dashboardService.getOrganizationDashboard("org-1", {});
    assert.equal(orgDash.vehiclesNum, 10);
    assert.equal(orgDash.activeRides, 1);
    assert.equal(orgDash.completedRides, 1);
    assert.equal(orgDash.canceledRides, 1);
    assert.equal(orgDash.morningRides, 2);
    assert.equal(orgDash.afternoonRides, 1);
    assert.deepEqual(orgDash.tripsByStatus, {
      notStarted: 0,
      inProgress: 1,
      finished: 1,
      canceled: 1,
    });
  });
});
