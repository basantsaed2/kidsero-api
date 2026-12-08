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

/** Contract v1.3 §6.2: NFC id of the bracelet, unique platform-wide. walletBalance is never accepted. */
const braceletNfcIdSchema = z.string().trim().min(1, "braceletNfcId cannot be empty").max(64, "braceletNfcId must be at most 64 characters");

export const createStudentSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  grade: z.string().trim().min(1, "Grade is required"),
  classroom: z.string().trim().min(1, "Classroom is required"),
  zoneId: z.string().trim().min(1, "Zone ID is required"),
  parentNum: z.string().trim().min(1, "Parent phone is required"),
  studentImage: fileUploadSchema.nullable().optional(),
  braceletNfcId: braceletNfcIdSchema.nullable().optional(),
});

export const updateStudentSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  grade: z.string().trim().min(1, "Grade cannot be empty").optional(),
  classroom: z.string().trim().min(1, "Classroom cannot be empty").optional(),
  zoneId: z.string().trim().min(1, "Zone ID cannot be empty").optional(),
  parentNum: z.string().trim().min(1, "Parent phone cannot be empty").optional(),
  studentImage: fileUploadSchema.nullable().optional(),
  /** null removes the bracelet. */
  braceletNfcId: braceletNfcIdSchema.nullable().optional(),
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

export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type AddExistingStudentInput = z.infer<typeof addExistingStudentSchema>;
