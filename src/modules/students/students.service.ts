import { Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { studentsRepository } from "./students.repository";
import { CreateStudentInput, UpdateStudentInput } from "./students.schema";

function formatStudent(student: {
  id: string;
  name: string;
  grade: string;
  classroom: string;
  zoneId: string;
  parentNum: string;
  studentCode: string;
  studentImage: string | null;
  zone: { name: string; nameAr: string };
}) {
  return {
    id: student.id,
    name: student.name,
    grade: student.grade,
    classroom: student.classroom,
    zoneId: student.zoneId,
    zoneName: student.zone.name,
    zoneNameAr: student.zone.nameAr,
    parentNum: student.parentNum,
    studentCode: student.studentCode,
    studentImage: fileStorage.getPublicUrl(student.studentImage),
  };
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
    const zone = await studentsRepository.findZoneInOrgCity(organizationId, input.zoneId);
    if (!zone) {
      throw new BadRequestError("Validation failed", [
        { field: "zoneId", message: "Zone not found in organization's city" },
      ]);
    }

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
        });

        return formatStudent(created);
      } catch (err) {
        const isUniqueViolation =
          err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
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
      const zone = await studentsRepository.findZoneInOrgCity(organizationId, input.zoneId);
      if (!zone) {
        throw new BadRequestError("Validation failed", [
          { field: "zoneId", message: "Zone not found in organization's city" },
        ]);
      }
    }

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

    const updated = await studentsRepository.update(organizationId, id, updateData);
    return formatStudent(updated);
  },

  async remove(organizationId: string, id: string) {
    const existing = await studentsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Student not found");

    if (await studentsRepository.isInUse(organizationId, id)) {
      throw new ConflictError("Student is assigned to trips and cannot be deleted");
    }

    await studentsRepository.delete(organizationId, id);
    if (existing.studentImage) {
      await fileStorage.delete(existing.studentImage);
    }
    return {};
  },
};
