import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError } from "../../../src/core/errors/app-error";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { parentsRepository } from "../../../src/modules/parents/parents.repository";
import { addChildrenSchema } from "../../../src/modules/parents/parents.schema";
import { parentsService } from "../../../src/modules/parents/parents.service";

/** Contract §4.5: POST /api/parents/children links a child with a photo. */
describe("Link children with a photo (contract §4.5)", () => {
  const original = { ...parentsRepository };
  const storage = { save: fileStorage.save, delete: fileStorage.delete };
  const photo = (fileName: string) => ({ fileName, mimeType: "image/jpeg", base64: "AAAA" });
  const child = (studentCode: string, fileName = `${studentCode}.jpg`) => ({ studentCode, studentImage: photo(fileName) });
  let linked: unknown[];
  let deleted: string[];

  beforeEach(() => {
    linked = [];
    deleted = [];
    fileStorage.save = async (folder, file, field) => {
      if (file.fileName === "bad.pdf") throw new BadRequestError("Validation failed", [{ field, message: "Invalid mimeType" }]);
      return `${folder}/${file.fileName}`;
    };
    fileStorage.delete = async (path) => void deleted.push(path!);
    parentsRepository.findStudentsByCodes = (async (codes: string[]) =>
      codes.filter((c) => c !== "NOPE").reverse().map((studentCode) => ({ id: `id-${studentCode}`, studentCode }))) as unknown as typeof parentsRepository.findStudentsByCodes;
    parentsRepository.findLinkedStudentIds = (async () => []) as unknown as typeof parentsRepository.findLinkedStudentIds;
    parentsRepository.linkChildren = async (_parentId, children) => {
      linked.push(...children);
      return ["students/old.jpg"];
    };
    parentsRepository.findChildren = async () => [];
  });
  afterEach(() => {
    Object.assign(parentsRepository, original);
    Object.assign(fileStorage, storage);
  });

  const add = (...students: ReturnType<typeof child>[]) => parentsService.addChildren("par-1", { students });
  const field = (name: string) => (e: unknown) => (e instanceof BadRequestError || e instanceof ConflictError) && e.errors[0]!.field === name;

  it("body: a code and a photo for every child; repeated codes and the old studentCodes key are refused", () => {
    const paths = (b: unknown) => addChildrenSchema.safeParse(b).error?.issues.map((i) => i.path.join("."));
    assert.equal(paths({ students: [child("A")] }), undefined);
    assert.deepEqual(paths({ students: [{ studentCode: "A" }] }), ["students.0.studentImage"]);
    assert.deepEqual(paths({ students: [] }), ["students"]);
    assert.deepEqual(paths({ students: [child("A"), child(" A ")] }), ["students"]);
    assert.deepEqual(paths({ studentCodes: ["A"] }), ["students"]);
  });

  it("each photo goes to its own child and the replaced photo is deleted", async () => {
    await add(child("A"), child("B"));
    assert.deepEqual(linked, [{ studentId: "id-A", image: "students/A.jpg" }, { studentId: "id-B", image: "students/B.jpg" }]);
    assert.deepEqual(deleted, ["students/old.jpg"]);
  });

  it("unknown code → 400, already linked → 409: no photo is saved", async () => {
    await assert.rejects(() => add(child("A"), child("NOPE")), field("students"));
    parentsRepository.findLinkedStudentIds = (async () => [{ studentId: "id-A" }]) as unknown as typeof parentsRepository.findLinkedStudentIds;
    await assert.rejects(() => add(child("A")), (e: unknown) => e instanceof ConflictError && field("students")(e));
    assert.deepEqual([linked, deleted], [[], []]);
  });

  it("a bad photo or a failed link keeps nothing: the saved photos are deleted, the current ones stay", async () => {
    await assert.rejects(() => add(child("A"), child("B", "bad.pdf")), field("students.1.studentImage"));
    assert.deepEqual(linked, []);
    assert.deepEqual(deleted, ["students/A.jpg"]);

    deleted.length = 0;
    parentsRepository.linkChildren = async () => {
      throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "7" });
    };
    await assert.rejects(() => add(child("B")), ConflictError);
    assert.deepEqual(deleted, ["students/B.jpg"]);
  });
});
