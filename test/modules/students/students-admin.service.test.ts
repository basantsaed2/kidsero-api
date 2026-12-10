import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../src/prisma/client";
import { studentsAdminService } from "../../../src/modules/students/students-admin.service";

describe("Super admin GET /students", () => {
  const original = prisma.student;
  let findManyArgs: Record<string, unknown> | undefined;
  let countArgs: Record<string, unknown> | undefined;

  beforeEach(() => {
    findManyArgs = undefined;
    countArgs = undefined;
    Object.defineProperty(prisma, "student", {
      configurable: true,
      value: {
        findMany: async (args: Record<string, unknown>) => {
          findManyArgs = args;
          return [
            {
              id: "st1",
              name: "Ahmed",
              studentCode: "STU-0001",
              grade: "G5",
              classroom: "A",
              parentNum: "+201111111111",
              studentImage: null,
              walletBalance: new Prisma.Decimal("50.00"),
              zoneId: "z1",
              zone: { name: "Maadi", nameAr: "المعادي" },
              organizationId: "org1",
              organization: { id: "org1", name: "Future School", nameAr: "مدرسة المستقبل", logo: null, status: "active" },
            },
            {
              id: "st2",
              name: "Zed",
              studentCode: "STU-0002",
              grade: null,
              classroom: null,
              parentNum: "+201222222222",
              studentImage: null,
              walletBalance: new Prisma.Decimal("0.00"),
              zoneId: null,
              zone: null,
              organizationId: null,
              organization: null,
            },
          ];
        },
        count: async (args: Record<string, unknown>) => {
          countArgs = args;
          return 2;
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(prisma, "student", { value: original, configurable: true });
  });

  it("returns paginated students with each student's organization details", async () => {
    const page = await studentsAdminService.list({ page: 1, limit: 20 });
    assert.deepEqual(page.pagination, { page: 1, limit: 20, total: 2, totalPages: 1 });
    assert.deepEqual(page.items[0], {
      id: "st1",
      name: "Ahmed",
      studentCode: "STU-0001",
      grade: "G5",
      classroom: "A",
      parentNum: "+201111111111",
      studentImage: null,
      walletBalance: 50,
      zoneId: "z1",
      zoneName: "Maadi",
      zoneNameAr: "المعادي",
      organizationId: "org1",
      organizationName: "Future School",
      organizationNameAr: "مدرسة المستقبل",
      organization: { id: "org1", name: "Future School", nameAr: "مدرسة المستقبل", logo: null, status: "active" },
    });
    assert.equal(page.items[1]!.organization, null);
    assert.equal(page.items[1]!.organizationId, null);
    assert.ok(findManyArgs);
  });

  it("filters by search and organizationId", async () => {
    await studentsAdminService.list({ search: "STU", organizationId: "org1" });
    assert.deepEqual(countArgs!.where, {
      organizationId: "org1",
      OR: [
        { name: { contains: "STU" } },
        { studentCode: { contains: "STU" } },
        { parentNum: { contains: "STU" } },
      ],
    });
  });
});
