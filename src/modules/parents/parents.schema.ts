import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

/** Each child the parent links: the code and a photo of the child (contract §4.5). */
const linkedStudentsSchema = z
  .array(
    z.object({
      studentCode: z
        .string({ error: "studentCode is required" })
        .trim()
        .min(1, "Student code cannot be empty"),
      studentImage: fileUploadSchema,
    }),
    { error: "students must be an array" }
  )
  .min(1, "At least one student is required")
  .refine((list) => new Set(list.map((s) => s.studentCode)).size === list.length, "A student code is repeated");

// ── Device keys (extension, not in contract v2) ──
export const devicePlatformSchema = z.enum(["android", "ios"]);
export const deviceLanguageSchema = z.enum(["ar", "en"]);
const fcmTokenSchema = z.string().trim().min(1, "fcmToken cannot be empty").max(512, "fcmToken is too long");

/** Optional device keys on login/signup: fcmToken requires platform. */
const optionalDeviceFields = {
  fcmToken: fcmTokenSchema.optional(),
  platform: devicePlatformSchema.optional(),
  language: deviceLanguageSchema.optional(),
};

function requirePlatformWithToken(
  v: { fcmToken?: string | undefined; platform?: string | undefined },
  ctx: z.RefinementCtx
) {
  if (v.fcmToken && !v.platform) {
    ctx.addIssue({
      code: "custom",
      path: ["platform"],
      message: "platform is required when fcmToken is sent",
    });
  }
}

export const SAME_ALTERNATIVE_PHONE_MESSAGE = "alternativePhone cannot be the same as phone";

/** optional, null = none, not unique, never a login. */
const alternativePhoneSchema = z.string().trim().min(1, "alternativePhone cannot be empty").max(191).nullable().optional();

/** POST /api/parents/signup (+ optional device keys). Children are linked later, with POST /children. */
export const parentSignupSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    phone: z.string().trim().min(1, "Phone is required"),
    alternativePhone: alternativePhoneSchema,
    password: z.string().min(6, "Password must be at least 6 characters"),
    ...optionalDeviceFields,
  })
  .superRefine(requirePlatformWithToken)
  .refine((v) => !v.alternativePhone || v.alternativePhone !== v.phone, {
    path: ["alternativePhone"],
    message: SAME_ALTERNATIVE_PHONE_MESSAGE,
  });

/** POST /api/parents/login (contract v2 §4.2 + optional device keys). */
export const parentLoginSchema = z
  .object({
    phone: z.string().trim().min(1, "Phone is required"),
    password: z.string().min(1, "Password is required"),
    ...optionalDeviceFields,
  })
  .superRefine(requirePlatformWithToken);

/** PUT /api/parents/devices (extension, not in contract v2). */
export const registerDeviceSchema = z.object({
  token: fcmTokenSchema,
  platform: devicePlatformSchema,
  language: deviceLanguageSchema.optional(),
});

/** POST /api/parents/logout: no body, or { fcmToken } to remove that device. */
export const parentLogoutSchema = z.preprocess(
  (v) => (v === undefined || v === null ? {} : v),
  z.object({ fcmToken: fcmTokenSchema.optional() })
);

/** PUT /api/parents/profile (contract v2 §4.3). */
export const updateParentProfileSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
  alternativePhone: alternativePhoneSchema,
  password: z.string().min(6, "Password must be at least 6 characters").optional(),
  image: fileUploadSchema.nullable().optional(),
});

/** POST /api/parents/children (contract §4.5): the only way to link a child. */
export const addChildrenSchema = z.object({
  students: linkedStudentsSchema,
});

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/parents/home — optional date filter (YYYY-MM-DD). */
export const parentHomeQuerySchema = z.object({
  date: z.string().regex(isoDateRegex, "date must be YYYY-MM-DD").optional(),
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
export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
export type ParentLogoutInput = z.infer<typeof parentLogoutSchema>;

/** Device to register from login/signup, or null when no fcmToken was sent. */
export function deviceFromAuthInput(input: {
  fcmToken?: string | undefined;
  platform?: "android" | "ios" | undefined;
  language?: "ar" | "en" | undefined;
}): { token: string; platform: "android" | "ios"; language: "ar" | "en" } | null {
  if (!input.fcmToken || !input.platform) return null;
  return { token: input.fcmToken, platform: input.platform, language: input.language ?? "ar" };
}

/** GET /api/superadmin/parents (contract v1.3 §5.2). */
export const adminParentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
  hasActivePlan: z.enum(["true", "false"]).optional(),
});

export type AdminParentListQuery = z.infer<typeof adminParentListQuerySchema>;

// ── Contract v1.3 Phase 2 ───────────────────────────────────────────────────

/** GET /attendance (§9.6): both keys required. */
export const parentAttendanceQuerySchema = z.object({
  studentId: z.string().trim().min(1, "studentId is required"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
});

