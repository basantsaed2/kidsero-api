import { z } from "zod";
import { env } from "../../config/env";
import { fileUploadSchema } from "../../core/utils/file-storage";

/**
 * Payment methods (contract v1.4 §11). manual methods have no gateway fields
 * (sending one → 400 on that field); integration methods require all of them
 * on create. type never changes on PUT (§11.1).
 */

export const GATEWAY_KEYS = [
  "secretKey",
  "publicKey",
  "integrationId",
  "hmac",
  "callbackUrl",
  "environment",
  "isDefault",
  // Extensions (not in the contract): inquiry API key and redirection URL.
  "apiKey",
  "redirectionUrl",
] as const;

const notForManual = (field: string) =>
  z.never({ error: `${field} is not allowed for a manual payment method` }).optional();

/** Absolute http(s) URL (§11.3 callbackUrl). */
export const callbackUrlSchema = z
  .string({ error: "callbackUrl is required" })
  .trim()
  .max(500, "callbackUrl is too long")
  .refine((v) => {
    try {
      const u = new URL(v);
      return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.length > 0;
    } catch {
      return false;
    }
  }, "callbackUrl must be an absolute http(s) URL");

/**
 * redirectionUrl (extension): an absolute URL; https is required when
 * NODE_ENV is production (read at validation time).
 */
export function isValidRedirectionUrl(v: string, nodeEnv: string = env.NODE_ENV): boolean {
  try {
    const u = new URL(v);
    if (!u.hostname) return false;
    return nodeEnv === "production" ? u.protocol === "https:" : u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}
const redirectionUrlSchema = z
  .string({ error: "redirectionUrl must be a string" })
  .trim()
  .max(500, "redirectionUrl is too long")
  .refine((v) => isValidRedirectionUrl(v), "redirectionUrl must be an absolute URL (https in production)");
/** apiKey (extension): write-only, optional. */
const apiKeySchema = z.string({ error: "apiKey must be a string" }).max(2000);

const nameSchema = z.string({ error: "name is required" }).trim().min(1, "name is required").max(191);
const nameArSchema = z.string({ error: "nameAr is required" }).trim().min(1, "nameAr is required").max(191);
const isActiveSchema = z.boolean({ error: "isActive must be a boolean" });
const environmentSchema = z.enum(["test", "live"], { error: "environment must be test or live" });
const secretSchema = (field: string) => z.string({ error: `${field} is required` }).min(1, `${field} is required`).max(2000);
const publicKeySchema = z.string({ error: "publicKey is required" }).trim().min(1, "publicKey is required").max(255);
const integrationIdSchema = z.string({ error: "integrationId is required" }).trim().min(1, "integrationId is required").max(64);

const manualCreate = z
  .object({
    type: z.literal("manual"),
    name: nameSchema,
    nameAr: nameArSchema,
    logo: fileUploadSchema.nullable().optional(),
    isActive: isActiveSchema,
    secretKey: notForManual("secretKey"),
    publicKey: notForManual("publicKey"),
    integrationId: notForManual("integrationId"),
    hmac: notForManual("hmac"),
    callbackUrl: notForManual("callbackUrl"),
    environment: notForManual("environment"),
    isDefault: notForManual("isDefault"),
    apiKey: notForManual("apiKey"),
    redirectionUrl: notForManual("redirectionUrl"),
  })
  .strict();

const integrationCreate = z
  .object({
    type: z.literal("integration"),
    name: nameSchema,
    nameAr: nameArSchema,
    logo: fileUploadSchema.nullable().optional(),
    isActive: isActiveSchema,
    isDefault: z.boolean({ error: "isDefault must be a boolean" }),
    environment: environmentSchema,
    secretKey: secretSchema("secretKey"),
    publicKey: publicKeySchema,
    integrationId: integrationIdSchema,
    hmac: secretSchema("hmac"),
    callbackUrl: callbackUrlSchema,
    // Extensions, optional: without an apiKey the transaction inquiry is skipped.
    apiKey: apiKeySchema.optional(),
    redirectionUrl: redirectionUrlSchema.nullable().optional(),
  })
  .strict();

/** POST /api/superadmin/payment-methods. */
export const createPaymentMethodSchema = z.discriminatedUnion("type", [manualCreate, integrationCreate], {
  error: "type must be manual or integration",
});

/**
 * PUT /api/superadmin/payment-methods/{id}: every key optional. The rules that
 * depend on the stored type (gateway keys on a manual method, a type change)
 * are checked in the service with the stored row. secretKey / hmac: omitted or
 * "" keeps the stored value (§11.3: an empty string clears nothing).
 */
export const updatePaymentMethodSchema = z
  .object({
    type: z.enum(["manual", "integration"], { error: "type must be manual or integration" }).optional(),
    name: nameSchema.optional(),
    nameAr: nameArSchema.optional(),
    logo: fileUploadSchema.nullable().optional(),
    isActive: isActiveSchema.optional(),
    isDefault: z.boolean({ error: "isDefault must be a boolean" }).optional(),
    environment: environmentSchema.optional(),
    secretKey: z.string().max(2000).optional(),
    publicKey: publicKeySchema.optional(),
    integrationId: integrationIdSchema.optional(),
    hmac: z.string().max(2000).optional(),
    callbackUrl: callbackUrlSchema.optional(),
    // Omitted or "" keeps the stored apiKey; null clears redirectionUrl.
    apiKey: apiKeySchema.optional(),
    redirectionUrl: redirectionUrlSchema.nullable().optional(),
  })
  .strict();

const booleanQuery = z.preprocess(
  (v) => (v === "true" ? true : v === "false" ? false : v),
  z.boolean({ error: "isActive must be true or false" })
);

export const paymentMethodListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  type: z.enum(["manual", "integration"]).optional(),
  isActive: booleanQuery.optional(),
});

export type CreatePaymentMethodInput = z.infer<typeof createPaymentMethodSchema>;
export type UpdatePaymentMethodInput = z.infer<typeof updatePaymentMethodSchema>;
export type PaymentMethodListQuery = z.infer<typeof paymentMethodListQuerySchema>;
