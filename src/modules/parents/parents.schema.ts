import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

const studentCodesSchema = z
  .array(z.string().trim().min(1, "Student code cannot be empty"))
  .min(1, "At least one student code is required");

/** POST /api/parents/signup (contract v2 §4.1). */
export const parentSignupSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  studentCodes: studentCodesSchema,
});

/** POST /api/parents/login (contract v2 §4.2). */
export const parentLoginSchema = z.object({
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(1, "Password is required"),
});

/** PUT /api/parents/profile (contract v2 §4.3). */
export const updateParentProfileSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  image: fileUploadSchema.nullable().optional(),
});

/** POST /api/parents/children (contract v2 §4.5). */
export const addChildrenSchema = z.object({
  studentCodes: studentCodesSchema,
});

/** GET /api/parents/notifications (contract v2 §4.7). */
export const parentNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  studentId: z.string().trim().min(1).optional(),
});

export type ParentSignupInput = z.infer<typeof parentSignupSchema>;
export type ParentLoginInput = z.infer<typeof parentLoginSchema>;
export type UpdateParentProfileInput = z.infer<typeof updateParentProfileSchema>;
export type AddChildrenInput = z.infer<typeof addChildrenSchema>;
