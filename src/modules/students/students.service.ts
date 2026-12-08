import { Prisma } from "@prisma/client";
import { transfersService } from "../transfers/transfers.service";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { moneyToNumber } from "../../core/utils/money";
import { studentIdentityRepository } from "./student-identity.repository";
import { studentsRepository } from "./students.repository";
import {
  AddExistingStudentInput,
  CreateStudentInput,
  UpdateStudentInput,
} from "./students.schema";

/**
 * Org-panel student resource. Every student returned by the org panel is in
 * the caller's organization, so the placement fields are set in practice;
 * they are typed nullable because the column is nullable (contract v2 §2.8).
 */
function formatStudent(student: {
  id: string;
  name: string;
  grade: string | null;
  classroom: string | null;
  zoneId: string | null;
  parentNum: string;
  studentCode: string;
  studentImage: string | null;
  zone: { name: string; nameAr: string } | null;
  braceletNfcId: string | null;
  walletBalance: Prisma.Decimal;
}) {
  return {
    id: student.id,
    name: student.name,
    grade: student.grade,
    classroom: student.classroom,
    zoneId: student.zoneId,
    zoneName: student.zone?.name ?? null,
    zoneNameAr: student.zone?.nameAr ?? null,
    parentNum: student.parentNum,
    studentCode: student.studentCode,
    studentImage: fileStorage.getPublicUrl(student.studentImage),
    // Contract v1.3 §6.2 (walletBalance is read-only here).
    braceletNfcId: student.braceletNfcId,
    walletBalance: moneyToNumber(student.walletBalance),
  };
}

export const BRACELET_TAKEN_MESSAGE = "braceletNfcId already exists";
const braceletConflict = () =>
  new ConflictError(BRACELET_TAKEN_MESSAGE, [{ field: "braceletNfcId", message: BRACELET_TAKEN_MESSAGE }]);

function isBraceletViolation(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") return false;
  return JSON.stringify(err.meta ?? {}).includes("bracelet");
}

async function assertBraceletFree(braceletNfcId: string | null | undefined, studentId?: string) {
  if (!braceletNfcId) return;
  const other = await studentsRepository.findByBracelet(braceletNfcId);
  if (other && other.id !== studentId) throw braceletConflict();
}

export function formatStudentCode(seq: number): string {
  return `STU-${String(seq).padStart(4, "0")}`;
}

export function parseNextStudentSequence(latestCode: string | null): number {
  if (!latestCode) return 1;
  const match = latestCode.match(/^STU-(\d+)$/);
  if (!match || !match[1]) return 1;
  return Number.parseInt(match[1], 10) + 1;
}

async function assertZoneInOrgCity(organizationId: string, zoneId: string): Promise<void> {
  const zone = await studentsRepository.findZoneInOrgCity(organizationId, zoneId);
  if (!zone) {
    throw new BadRequestError("Validation failed", [
      { field: "zoneId", message: "Zone not found in organization's city" },
    ]);
  }
}

export const studentsService = {
  async list(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const grade = typeof query.grade === "string" && query.grade ? query.grade : undefined;
    const classroom =
      typeof query.classroom === "string" && query.classroom ? query.classroom : undefined;
    const zoneId = typeof query.zoneId === "string" && query.zoneId ? query.zoneId : undefined;

    const { items, total } = await studentsRepository.findMany(organizationId, {
      skip,
      take: limit,
      search,
      grade,
      classroom,
      zoneId,
    });

    return buildPaginatedResult(items.map(formatStudent), total, page, limit);
  },

  async getById(organizationId: string, id: string) {
    const student = await studentsRepository.findById(organizationId, id);
    if (!student) throw new NotFoundError("Student not found");
    return formatStudent(student);
  },

  async create(organizationId: string, input: CreateStudentInput) {
    await assertZoneInOrgCity(organizationId, input.zoneId);
    await assertBraceletFree(input.braceletNfcId);

    const imagePath = input.studentImage
      ? await fileStorage.save("students", input.studentImage, "studentImage")
      : null;

    const maxRetries = 5;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const latestCode = await studentsRepository.findLatestStudentCode();
        const nextSeq = parseNextStudentSequence(latestCode) + attempt;
        const studentCode = formatStudentCode(nextSeq);

        const created = await studentsRepository.create(organizationId, {
          name: input.name,
          studentCode,
          grade: input.grade,
          classroom: input.classroom,
          zoneId: input.zoneId,
          parentNum: input.parentNum,
          studentImage: imagePath,
          braceletNfcId: input.braceletNfcId ?? null,
        });

        return formatStudent(created);
      } catch (err) {
        const isUniqueViolation =
          err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
        if (isBraceletViolation(err)) {
          if (imagePath) await fileStorage.delete(imagePath);
          throw braceletConflict();
        }
        if (isUniqueViolation && attempt < maxRetries - 1) {
          continue;
        }
        if (imagePath) {
          await fileStorage.delete(imagePath);
        }
        throw err;
      }
    }

    if (imagePath) {
      await fileStorage.delete(imagePath);
    }
    throw new ConflictError("Failed to generate unique student code, please retry");
  },

  async update(organizationId: string, id: string, input: UpdateStudentInput) {
    const existing = await studentsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Student not found");

    if (input.zoneId !== undefined) {
      await assertZoneInOrgCity(organizationId, input.zoneId);
    }
    await assertBraceletFree(input.braceletNfcId, id);

    const nextImage = await replaceFileOnUpdate(
      "students",
      input.studentImage,
      existing.studentImage,
      "studentImage"
    );

    const updateData: Parameters<typeof studentsRepository.update>[2] = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.grade !== undefined) updateData.grade = input.grade;
    if (input.classroom !== undefined) updateData.classroom = input.classroom;
    if (input.zoneId !== undefined) updateData.zoneId = input.zoneId;
    if (input.parentNum !== undefined) updateData.parentNum = input.parentNum;
    if (input.studentImage !== undefined && input.studentImage !== null) {
      updateData.studentImage = nextImage;
    }
    if (input.braceletNfcId !== undefined) updateData.braceletNfcId = input.braceletNfcId;

    try {
      const updated = await studentsRepository.update(organizationId, id, updateData);
      return formatStudent(updated);
    } catch (err) {
      if (isBraceletViolation(err)) throw braceletConflict();
      throw err;
    }
  },

  /**
   * GET /students/existing — students NOT in this organization (in another one
   * or in none), by name or exact studentCode. Empty search → [].
   */
  async searchExisting(organizationId: string, query: Record<string, unknown>) {
    const { skip, limit, search } = parsePagination(query);
    if (!search) return [];

    const rows = await studentIdentityRepository.searchOutsideOrganization(organizationId, {
      search,
      skip,
      take: limit,
    });
    return rows.map((s) => ({
      id: s.id,
      studentCode: s.studentCode,
      name: s.name,
      studentImage: fileStorage.getPublicUrl(s.studentImage),
      parentNum: s.parentNum,
      currentOrganization: s.organization
        ? { id: s.organization.id, name: s.organization.name, nameAr: s.organization.nameAr }
        : null,
    }));
  },

  /**
   * POST /students/add-existing (contract v1.3 §6.3).
   * - Student in no organization → placed here immediately (`kind: "added"`).
   * - Student in another organization → a transfer request for the linked
   *   parents (`kind: "transfer"`); the student moves only when a parent accepts.
   */
  async addExisting(
    organizationId: string,
    input: AddExistingStudentInput
  ): Promise<
    | { kind: "added"; data: ReturnType<typeof formatStudent> }
    | { kind: "transfer"; data: Awaited<ReturnType<typeof transfersService.requestTransfer>> }
  > {
    const student = await studentIdentityRepository.findAnyById(input.studentId);
    if (!student) throw new NotFoundError("Student not found");
    if (student.organizationId === organizationId) {
      throw new ConflictError("Student is already in this organization");
    }

    await assertZoneInOrgCity(organizationId, input.zoneId);

    if (student.organizationId) {
      const transfer = await transfersService.requestTransfer(organizationId, {
        studentId: student.id,
        expectedFromOrganizationId: student.organizationId,
        grade: input.grade,
        classroom: input.classroom,
        zoneId: input.zoneId,
      });
      return { kind: "transfer", data: transfer };
    }

    const result = await studentIdentityRepository.placeInOrganization({
      organizationId,
      studentId: student.id,
      previousOrganizationId: student.organizationId,
      grade: input.grade,
      classroom: input.classroom,
      zoneId: input.zoneId,
    });
    if (result === "inProgress") {
      throw new ConflictError(
        "Student is on a trip in progress in their current organization and cannot be moved now"
      );
    }
    if (result === "conflict") {
      throw new ConflictError("Student was changed by another request, please retry");
    }

    return { kind: "added", data: await studentsService.getById(organizationId, student.id) };
  },

  /**
   * DELETE /students/{id} — removes the student from THIS organization only.
   * The person, studentCode and photo stay (another organization can add the
   * student later). 409 while the student is on an active trip of this org.
   */
  async remove(organizationId: string, id: string) {
    const existing = await studentsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Student not found");

    if (await studentIdentityRepository.isOnActiveTrip(organizationId, id)) {
      throw new ConflictError("Student is assigned to active trips and cannot be removed");
    }

    const count = await studentIdentityRepository.removeFromOrganization(organizationId, id);
    if (count === 0) throw new NotFoundError("Student not found");
    return {};
  },
};
