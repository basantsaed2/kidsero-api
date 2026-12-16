import { describe, it, afterEach } from "node:test";
import { transfersService } from "../../../src/modules/transfers/transfers.service";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { prisma } from "../../../src/prisma/client";
import { studentIdentityRepository } from "../../../src/modules/students/student-identity.repository";
import { studentsRepository } from "../../../src/modules/students/students.repository";
import { studentsService } from "../../../src/modules/students/students.service";

const ORG = "org-1";

function studentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    organizationId: ORG,
    studentCode: "STU-0001",
    name: "Ahmed",
    grade: "5",
    classroom: "A",
    zoneId: "z1",
    parentNum: "+2012",
    studentImage: null,
    parentNum2: null,
    parentLinks: [],
    walletBalance: new Prisma.Decimal(0),
    createdAt: new Date(),
    updatedAt: new Date(),
    zone: { name: "Zone", nameAr: "منطقة" },
    ...overrides,
  };
}

describe("Students as a platform-wide identity (contract v2 §2.8)", () => {
  const origIdentity = { ...studentIdentityRepository };
  const origStudents = { ...studentsRepository };
  const origTx = prisma.$transaction;
  const origStudentDelegate = prisma.student;

  afterEach(() => {
    Object.assign(studentIdentityRepository, origIdentity);
    Object.assign(studentsRepository, origStudents);
    prisma.$transaction = origTx;
    Object.defineProperty(prisma, "student", { value: origStudentDelegate, configurable: true });
  });

  // ── GET /students/existing ────────────────────────────────────────────────

  it("existing search: empty search returns [] without querying", async () => {
    let called = false;
    studentIdentityRepository.searchOutsideOrganization = (async () => {
      called = true;
      return [];
    }) as unknown as typeof studentIdentityRepository.searchOutsideOrganization;

    assert.deepEqual(await studentsService.searchExisting(ORG, {}), []);
    assert.deepEqual(await studentsService.searchExisting(ORG, { search: "   " }), []);
    assert.equal(called, false);
  });

  it("existing search: excludes this org, includes other orgs and no org, matches name or EXACT code", async () => {
    let where: unknown;
    Object.defineProperty(prisma, "student", {
      value: {
        findMany: async (args: { where: unknown }) => {
          where = args.where;
          return [
            {
              id: "s1",
              studentCode: "STU-0001",
              name: "Ahmed",
              studentImage: null,
              parentNum: "+2012",
              organizationId: "org-2",
              organization: { id: "org-2", name: "Future School", nameAr: "مدرسة المستقبل" },
            },
            {
              id: "s2",
              studentCode: "STU-0002",
              name: "Ahmed Ali",
              studentImage: null,
              parentNum: "+2013",
              organizationId: null,
              organization: null,
            },
          ];
        },
      },
      configurable: true,
    });

    const out = await studentsService.searchExisting(ORG, { search: "STU-0001" });

    assert.deepEqual(where, {
      AND: [
        { OR: [{ organizationId: null }, { organizationId: { not: ORG } }] },
        { OR: [{ name: { contains: "STU-0001" } }, { studentCode: "STU-0001" }] },
      ],
    });
    assert.deepEqual(out, [
      {
        id: "s1",
        studentCode: "STU-0001",
        name: "Ahmed",
        studentImage: null,
        parentNum: "+2012",
        currentOrganization: { id: "org-2", name: "Future School", nameAr: "مدرسة المستقبل" },
      },
      {
        id: "s2",
        studentCode: "STU-0002",
        name: "Ahmed Ali",
        studentImage: null,
        parentNum: "+2013",
        currentOrganization: null,
      },
    ]);
  });

  // ── POST /students/add-existing ───────────────────────────────────────────

  const addInput = { studentId: "s1", grade: "3", classroom: "B", zoneId: "z9" };

  it("add-existing: 404 when the student does not exist", async () => {
    studentIdentityRepository.findAnyById = (async () => null) as unknown as typeof studentIdentityRepository.findAnyById;
    await assert.rejects(
      () => studentsService.addExisting(ORG, addInput),
      (err: unknown) => err instanceof NotFoundError
    );
  });

  it("add-existing: 409 when the student is already in this organization", async () => {
    studentIdentityRepository.findAnyById = (async () => ({
      id: "s1",
      organizationId: ORG,
    })) as unknown as typeof studentIdentityRepository.findAnyById;
    await assert.rejects(
      () => studentsService.addExisting(ORG, addInput),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("add-existing: 400 (field zoneId) for a zone outside this organization's city", async () => {
    studentIdentityRepository.findAnyById = (async () => ({
      id: "s1",
      organizationId: null,
    })) as unknown as typeof studentIdentityRepository.findAnyById;
    studentsRepository.findZoneInOrgCity = (async () => null) as typeof studentsRepository.findZoneInOrgCity;
    let placed = false;
    studentIdentityRepository.placeInOrganization = (async () => {
      placed = true;
      return "ok";
    }) as typeof studentIdentityRepository.placeInOrganization;

    await assert.rejects(
      () => studentsService.addExisting(ORG, addInput),
      (err: unknown) => err instanceof BadRequestError && err.errors.some((e) => e.field === "zoneId")
    );
    assert.equal(placed, false);
  });

  it("add-existing (v1.3 §6.3): a student of another organization gets a transfer request and does not move", async () => {
    studentIdentityRepository.findAnyById = (async () => ({
      id: "s1",
      organizationId: "org-old",
    })) as unknown as typeof studentIdentityRepository.findAnyById;
    studentsRepository.findZoneInOrgCity = (async () => ({ id: "z9" })) as typeof studentsRepository.findZoneInOrgCity;
    let placed = false;
    studentIdentityRepository.placeInOrganization = (async () => {
      placed = true;
      return "ok";
    }) as typeof studentIdentityRepository.placeInOrganization;
    const origRequest = transfersService.requestTransfer;
    let requestArgs: unknown = null;
    transfersService.requestTransfer = (async (orgId: string, input: unknown) => {
      requestArgs = { orgId, input };
      return { id: "tr1", status: "pending" };
    }) as unknown as typeof transfersService.requestTransfer;
    try {
      const out = await studentsService.addExisting(ORG, addInput);
      assert.equal(out.kind, "transfer");
      assert.equal(placed, false);
      assert.deepEqual(requestArgs, {
        orgId: ORG,
        input: { studentId: "s1", expectedFromOrganizationId: "org-old", grade: addInput.grade, classroom: addInput.classroom, zoneId: addInput.zoneId },
      });
    } finally {
      transfersService.requestTransfer = origRequest;
    }
  });

  it("move (used by an accepted transfer): one transaction, keeps identity fields, cleans old trips, cancels other pending requests", async () => {
    const calls: Array<{ op: string; args: unknown }> = [];
    const tx = {
      tripStudent: {
        count: async (args: unknown) => {
          calls.push({ op: "tripStudent.count", args });
          return 0;
        },
        deleteMany: async (args: unknown) => {
          calls.push({ op: "tripStudent.deleteMany", args });
          return { count: 1 };
        },
      },
      student: {
        updateMany: async (args: unknown) => {
          calls.push({ op: "student.updateMany", args });
          return { count: 1 };
        },
      },
      schoolBusRequest: {
        updateMany: async (args: unknown) => {
          calls.push({ op: "schoolBusRequest.updateMany", args });
          return { count: 0 };
        },
      },
      studentTransferRequest: {
        updateMany: async (args: unknown) => {
          calls.push({ op: "studentTransferRequest.updateMany", args });
          return { count: 0 };
        },
      },
    };
    let txCount = 0;
    prisma.$transaction = (async (fn: (t: unknown) => Promise<unknown>) => {
      txCount++;
      return fn(tx);
    }) as typeof prisma.$transaction;

    const result = await studentIdentityRepository.placeInOrganization({
      organizationId: ORG,
      studentId: "s1",
      previousOrganizationId: "org-old",
      grade: "3",
      classroom: "B",
      zoneId: "z9",
    });

    assert.equal(result, "ok");
    assert.equal(txCount, 1);
    assert.deepEqual(
      calls.map((c) => c.op),
      ["tripStudent.count", "tripStudent.deleteMany", "schoolBusRequest.updateMany", "student.updateMany", "studentTransferRequest.updateMany"]
    );
    assert.deepEqual(calls[0]!.args, {
      where: { studentId: "s1", trip: { organizationId: "org-old", runs: { some: { status: "inProgress" } } } },
    });
    assert.deepEqual(calls[1]!.args, {
      where: {
        studentId: "s1",
        trip: { organizationId: "org-old", runs: { none: { status: { in: ["finished", "inProgress"] } } } },
      },
    });
    // Only the placement changes; id/studentCode/name/studentImage/parentNum are never written.
    assert.deepEqual(calls[3]!.args, {
      where: { id: "s1", organizationId: "org-old" },
      data: { organizationId: ORG, grade: "3", classroom: "B", zoneId: "z9" },
    });
  });

  it("move: inProgress run in the old org aborts before touching anything", async () => {
    const ops: string[] = [];
    prisma.$transaction = (async (fn: (t: unknown) => Promise<unknown>) =>
      fn({
        tripStudent: {
          count: async () => {
            ops.push("count");
            return 1;
          },
          deleteMany: async () => {
            ops.push("deleteMany");
            return { count: 0 };
          },
        },
        student: {
          updateMany: async () => {
            ops.push("updateMany");
            return { count: 1 };
          },
        },
      })) as typeof prisma.$transaction;

    const result = await studentIdentityRepository.placeInOrganization({
      organizationId: ORG,
      studentId: "s1",
      previousOrganizationId: "org-old",
      grade: "3",
      classroom: "B",
      zoneId: "z9",
    });
    assert.equal(result, "inProgress");
    assert.deepEqual(ops, ["count"]);
  });

  it("add-existing: a student in no organization is placed without touching trips; response = GET /students/{id}", async () => {
    studentIdentityRepository.findAnyById = (async () => ({
      id: "s1",
      organizationId: null,
    })) as unknown as typeof studentIdentityRepository.findAnyById;
    studentsRepository.findZoneInOrgCity = (async () => ({ id: "z9" })) as typeof studentsRepository.findZoneInOrgCity;
    let placeArgs: { previousOrganizationId: string | null } | undefined;
    studentIdentityRepository.placeInOrganization = (async (p: { previousOrganizationId: string | null }) => {
      placeArgs = p;
      return "ok";
    }) as typeof studentIdentityRepository.placeInOrganization;
    studentsRepository.findById = (async (orgId: string) =>
      orgId === ORG
        ? studentRow({ grade: "3", classroom: "B", zoneId: "z9" })
        : null) as unknown as typeof studentsRepository.findById;

    const result = await studentsService.addExisting(ORG, addInput);
    assert.equal(result.kind, "added");
    const out = result.data as Exclude<typeof result, { kind: "transfer" }>["data"];
    assert.equal(placeArgs?.previousOrganizationId, null);
    assert.equal(out.id, "s1");
    assert.equal(out.studentCode, "STU-0001");
    assert.equal(out.name, "Ahmed");
    assert.equal(out.grade, "3");
    assert.equal(out.zoneId, "z9");
    assert.equal(out.zoneName, "Zone");
  });

  // ── DELETE /students/{id} ─────────────────────────────────────────────────

  it("delete: removes the student from this organization only (the person stays)", async () => {
    studentsRepository.findById = (async () => studentRow()) as unknown as typeof studentsRepository.findById;
    studentIdentityRepository.isOnActiveTrip = (async () => false) as typeof studentIdentityRepository.isOnActiveTrip;
    let updateArgs: unknown;
    let cancelArgs: { where: unknown; data: { status: string } } | undefined;
    prisma.$transaction = (async (fn: (t: unknown) => Promise<unknown>) =>
      fn({
        student: {
          updateMany: async (args: unknown) => {
            updateArgs = args;
            return { count: 1 };
          },
          delete: async () => {
            throw new Error("students must never be hard-deleted");
          },
        },
        schoolBusRequest: { updateMany: async () => ({ count: 0 }) },
        studentTransferRequest: {
          updateMany: async (args: { where: unknown; data: { status: string } }) => {
            cancelArgs = args;
            return { count: 1 };
          },
        },
      })) as typeof prisma.$transaction;

    assert.deepEqual(await studentsService.remove(ORG, "s1"), {});
    assert.deepEqual(updateArgs, {
      where: { id: "s1", organizationId: ORG },
      data: { organizationId: null, grade: null, classroom: null, zoneId: null },
    });
    // v1.3 decision: pending transfer requests of a student who leaves are canceled.
    assert.deepEqual(cancelArgs?.where, { studentId: "s1", status: "pending" });
    assert.equal(cancelArgs?.data.status, "canceled");
  });

  it("delete: 409 while the student is on an active trip of this organization", async () => {
    studentsRepository.findById = (async () => studentRow()) as unknown as typeof studentsRepository.findById;
    studentIdentityRepository.isOnActiveTrip = (async () => true) as typeof studentIdentityRepository.isOnActiveTrip;
    await assert.rejects(
      () => studentsService.remove(ORG, "s1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  // ── org isolation (tenant-scoped lookups) ─────────────────────────────────

  it("get / update / delete return 404 for a student that is not in this organization", async () => {
    studentsRepository.findById = (async () => null) as unknown as typeof studentsRepository.findById;
    let removed = false;
    studentIdentityRepository.removeFromOrganization = (async () => {
      removed = true;
      return 1;
    }) as typeof studentIdentityRepository.removeFromOrganization;

    for (const call of [
      () => studentsService.getById(ORG, "s-other"),
      () => studentsService.update(ORG, "s-other", { name: "X" }),
      () => studentsService.remove(ORG, "s-other"),
    ]) {
      await assert.rejects(call, (err: unknown) => err instanceof NotFoundError && err.statusCode === 404);
    }
    assert.equal(removed, false);
  });
});
