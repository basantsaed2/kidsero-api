import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

export const studentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  grade: z.string().trim().min(1).optional(),
  classroom: z.string().trim().min(1).optional(),
  zoneId: z.string().trim().min(1).optional(),
});

/** Extension: optional second parent phone; null clears it. */
const parentNum2Schema = z.string().trim().min(1, "parentNum2 cannot be empty").max(191).nullable().optional();

/**
 * there is no bracelet field on the student (the bracelet)
 * carries the server-generated studentCode). studentCode and walletBalance are
 * never accepted; unknown keys are stripped like on the other student bodies.
 */
export const createStudentSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  grade: z.string().trim().min(1, "Grade is required"),
  classroom: z.string().trim().min(1, "Classroom is required"),
  zoneId: z.string().trim().min(1, "Zone ID is required"),
  parentNum: z.string().trim().min(1, "Parent phone is required"),
  parentNum2: parentNum2Schema,
  studentImage: fileUploadSchema.nullable().optional(),
});

export const updateStudentSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  grade: z.string().trim().min(1, "Grade cannot be empty").optional(),
  classroom: z.string().trim().min(1, "Classroom cannot be empty").optional(),
  zoneId: z.string().trim().min(1, "Zone ID cannot be empty").optional(),
  parentNum: z.string().trim().min(1, "Parent phone cannot be empty").optional(),
  parentNum2: parentNum2Schema,
  studentImage: fileUploadSchema.nullable().optional(),
});

/** GET /students/existing — name or exact studentCode; empty search → []. */
export const existingStudentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
});

/** POST /students/add-existing — the new placement in the logged-in organization. */
export const addExistingStudentSchema = z.object({
  studentId: z.string().trim().min(1, "studentId is required"),
  grade: z.string().trim().min(1, "Grade is required"),
  classroom: z.string().trim().min(1, "Classroom is required"),
  zoneId: z.string().trim().min(1, "Zone ID is required"),
});

export const adminStudentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().optional(),
  organizationId: z.string().trim().min(1).optional(),
});

export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type AddExistingStudentInput = z.infer<typeof addExistingStudentSchema>;
export type AdminStudentListQuery = z.infer<typeof adminStudentListQuerySchema>;
