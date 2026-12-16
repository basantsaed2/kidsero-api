import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { studentsRepository } from "../../../src/modules/students/students.repository";
import { studentsService } from "../../../src/modules/students/students.service";
import { createStudentSchema, updateStudentSchema } from "../../../src/modules/students/students.schema";

/**
 * Contract v1.5 §14A.1: there is no bracelet field on the student; the bracelet
 * carries the server-generated studentCode. walletBalance stays read-only (v1.3 §6.2).
 */
describe("Student bracelet and wallet (contract v1.5 §14A.1, v1.3 §6.2)", () => {
  const original = { ...studentsRepository };
  const row = (over: Record<string, unknown> = {}) => ({
    id: "s1",
    name: "Ahmed",
    grade: "3",
    classroom: "A",
    zoneId: "z1",
    parentNum: "+2012",
    parentNum2: null,
    parentLinks: [],
    studentCode: "STU-0001",
    studentImage: null,
    zone: { name: "Zone", nameAr: "منطقة" },
    walletBalance: new Prisma.Decimal("7.50"),
    ...over,
  });
  let writes: Array<Record<string, unknown>>;

  beforeEach(() => {
    writes = [];
    studentsRepository.findZoneInOrgCity = (async () => ({ id: "z1" })) as typeof studentsRepository.findZoneInOrgCity;
    studentsRepository.findLatestStudentCode = async () => null;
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

  it("schema: braceletNfcId, studentCode and walletBalance are never accepted (stripped) on create and update", () => {
    const created = createStudentSchema.parse({ ...input, walletBalance: 1000, braceletNfcId: "NFC-1", studentCode: "STU-9999" });
    for (const key of ["walletBalance", "braceletNfcId", "studentCode"]) assert.ok(!(key in created), key);
    const updated = updateStudentSchema.parse({ walletBalance: 5, braceletNfcId: "NFC-1", studentCode: "STU-9999" });
    assert.deepEqual(updated, {});
  });

  it("create: the server generates studentCode; the response has no braceletNfcId and walletBalance as a number", async () => {
    const out = await studentsService.create("oA", input);
    assert.equal(writes[0]!.studentCode, "STU-0001");
    assert.ok(!("braceletNfcId" in writes[0]!));
    assert.ok(!("braceletNfcId" in out));
    assert.equal(out.studentCode, "STU-0001");
    assert.equal(out.walletBalance, 7.5);
  });

  it("update: nothing bracelet-related is written", async () => {
    const out = await studentsService.update("oA", "s1", { name: "New" });
    assert.deepEqual(writes.at(-1), { name: "New" });
    assert.ok(!("braceletNfcId" in out));
  });

  it("parentNum2: the school's number first, then a linked parent's alternative phone, else null", async () => {
    const show = async (over: Record<string, unknown>) => {
      studentsRepository.findById = (async () => row(over)) as unknown as typeof studentsRepository.findById;
      return (await studentsService.getById("oA", "s1")).parentNum2;
    };
    const parentLinks = [{ parent: { alternativePhone: "+2099" } }];
    assert.equal(await show({ parentNum2: "+2055", parentLinks }), "+2055");
    assert.equal(await show({ parentLinks }), "+2099");
    assert.equal(await show({}), null);
  });

  it("parentNum2: optional on create and update; null clears it, omitting it keeps it, blank is refused", async () => {
    await studentsService.create("oA", createStudentSchema.parse(input));
    assert.equal(writes.at(-1)!.parentNum2, null);
    const created = await studentsService.create("oA", createStudentSchema.parse({ ...input, parentNum2: " +2055 " }));
    assert.equal(created.parentNum2, "+2055");
    await studentsService.update("oA", "s1", updateStudentSchema.parse({ parentNum2: null }));
    assert.deepEqual(writes.at(-1), { parentNum2: null });
    await studentsService.update("oA", "s1", updateStudentSchema.parse({ grade: "4" }));
    assert.deepEqual(writes.at(-1), { grade: "4" });
    assert.equal(updateStudentSchema.safeParse({ parentNum2: " " }).success, false);
  });
});
