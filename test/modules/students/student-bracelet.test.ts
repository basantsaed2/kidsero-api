import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { ConflictError } from "../../../src/core/errors/app-error";
import { studentsRepository } from "../../../src/modules/students/students.repository";
import { BRACELET_TAKEN_MESSAGE, studentsService } from "../../../src/modules/students/students.service";
import { createStudentSchema, updateStudentSchema } from "../../../src/modules/students/students.schema";

/** Contract v1.3 §6.2: braceletNfcId (unique platform-wide) and the read-only walletBalance. */
describe("Student bracelet and wallet (contract v1.3 §6.2)", () => {
  const original = { ...studentsRepository };
  const row = (over: Record<string, unknown> = {}) => ({
    id: "s1",
    name: "Ahmed",
    grade: "3",
    classroom: "A",
    zoneId: "z1",
    parentNum: "+2012",
    studentCode: "STU-0001",
    studentImage: null,
    zone: { name: "Zone", nameAr: "منطقة" },
    braceletNfcId: null,
    walletBalance: new Prisma.Decimal("7.50"),
    ...over,
  });
  let taken: Record<string, string>;
  let writes: Array<Record<string, unknown>>;

  beforeEach(() => {
    taken = { "NFC-OTHER": "s9", "NFC-MINE": "s1" };
    writes = [];
    studentsRepository.findZoneInOrgCity = (async () => ({ id: "z1" })) as typeof studentsRepository.findZoneInOrgCity;
    studentsRepository.findLatestStudentCode = async () => null;
    studentsRepository.findByBracelet = (async (nfc: string) => (taken[nfc] ? { id: taken[nfc] } : null)) as typeof studentsRepository.findByBracelet;
    studentsRepository.findById = (async () => row()) as unknown as typeof studentsRepository.findById;
    studentsRepository.create = (async (_o: string, data: Record<string, unknown>) => {
      writes.push(data);
      return row(data);
    }) as unknown as typeof studentsRepository.create;
    studentsRepository.update = (async (_o: string, _id: string, data: Record<string, unknown>) => {
      writes.push(data);
      return row(data);
    }) as unknown as typeof studentsRepository.update;
  });
  afterEach(() => Object.assign(studentsRepository, original));

  const input = { name: "Ahmed", grade: "3", classroom: "A", zoneId: "z1", parentNum: "+2012" };

  it("schema: walletBalance is never accepted from the organization (stripped)", () => {
    const parsed = createStudentSchema.parse({ ...input, walletBalance: 1000, braceletNfcId: "NFC-1" });
    assert.ok(!("walletBalance" in parsed));
    assert.ok(!("walletBalance" in updateStudentSchema.parse({ walletBalance: 5 })));
  });

  it("create: stores the bracelet and returns walletBalance as a number; 409 when another student has it", async () => {
    const out = await studentsService.create("oA", { ...input, braceletNfcId: "NFC-NEW" });
    assert.equal(out.braceletNfcId, "NFC-NEW");
    assert.equal(out.walletBalance, 7.5);
    await assert.rejects(
      () => studentsService.create("oA", { ...input, braceletNfcId: "NFC-OTHER" }),
      (e: unknown) => e instanceof ConflictError && e.message === BRACELET_TAKEN_MESSAGE && e.errors[0]!.field === "braceletNfcId"
    );
  });

  it("create: a bracelet unique violation from the database is a 409, not a student-code retry", async () => {
    let calls = 0;
    studentsRepository.create = (async () => {
      calls++;
      throw new Prisma.PrismaClientKnownRequestError("Unique constraint", {
        code: "P2002",
        clientVersion: "7.10.1",
        meta: { target: "students_bracelet_nfc_id_key" },
      });
    }) as unknown as typeof studentsRepository.create;
    await assert.rejects(() => studentsService.create("oA", { ...input, braceletNfcId: "NFC-RACE" }), ConflictError);
    assert.equal(calls, 1);
  });

  it("update: keeping its own bracelet is fine, another student's is 409, null removes it", async () => {
    await studentsService.update("oA", "s1", { braceletNfcId: "NFC-MINE" });
    await assert.rejects(() => studentsService.update("oA", "s1", { braceletNfcId: "NFC-OTHER" }), ConflictError);
    const out = await studentsService.update("oA", "s1", { braceletNfcId: null });
    assert.equal(out.braceletNfcId, null);
    assert.deepEqual(writes.at(-1), { braceletNfcId: null });
  });
});
