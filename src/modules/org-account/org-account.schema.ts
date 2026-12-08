import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";

/**
 * Organization panel self-service (extension, not in contract v2: §2.11 only
 * defines GET /profile). Unknown keys → 400; keys that exist on the
 * organization or the admin but can never be changed here → 400 with
 * errors[].field = that key.
 */

const notEditable = (field: string) =>
  z.never({ error: `${field} cannot be changed here` }).optional();

const passwordSchema = z.string().min(6, "Password must be at least 6 characters");

/** currentPassword is required whenever a new password is sent. */
function requireCurrentPassword(value: { password?: string | undefined; currentPassword?: string | undefined }, ctx: z.RefinementCtx) {
  if (value.password !== undefined && (value.currentPassword === undefined || value.currentPassword.length === 0)) {
    ctx.addIssue({ code: "custom", path: ["currentPassword"], message: "Current password is required to change the password" });
  }
}

/** PUT /api/organization/profile (owner only). */
export const updateOrganizationProfileSchema = z
  .object({
    name: z.string().trim().min(1, "Name cannot be empty").optional(),
    nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
    phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
    address: z.string().trim().min(1, "Address cannot be empty").optional(),
    addressAr: z.string().trim().min(1, "Arabic address cannot be empty").optional(),
    logo: fileUploadSchema.nullable().optional(),
    password: passwordSchema.optional(),
    currentPassword: z.string().optional(),
    email: notEditable("email"),
    status: notEditable("status"),
    planId: notEditable("planId"),
    cityId: notEditable("cityId"),
    countryId: notEditable("countryId"),
    orgTypeId: notEditable("orgTypeId"),
    orgCollectCash: notEditable("orgCollectCash"),
    cuttingDate: notEditable("cuttingDate"),
    dueDuration: notEditable("dueDuration"),
    collectDate: notEditable("collectDate"),
  })
  .strict()
  .superRefine(requireCurrentPassword);

/** PUT /api/organization/account (the logged-in user's own login fields). */
export const updateOrganizationAccountSchema = z
  .object({
    name: z.string().trim().min(1, "Name cannot be empty").optional(),
    email: z.string().trim().email("Email is invalid").optional(),
    password: passwordSchema.optional(),
    currentPassword: z.string().optional(),
    roleId: notEditable("roleId"),
    organizationId: notEditable("organizationId"),
    id: notEditable("id"),
  })
  .strict()
  .superRefine(requireCurrentPassword);

export type UpdateOrganizationProfileInput = z.infer<typeof updateOrganizationProfileSchema>;
export type UpdateOrganizationAccountInput = z.infer<typeof updateOrganizationAccountSchema>;
