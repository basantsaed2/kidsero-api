import { randomUUID } from "node:crypto";
import { PaymentMethod, Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { decryptSecret, encryptSecret } from "../../core/utils/secret-box";
import { prisma } from "../../prisma/client";
import { paymentMethodsRepository } from "./payment-methods.repository";
import {
  CreatePaymentMethodInput,
  GATEWAY_KEYS,
  PaymentMethodListQuery,
  UpdatePaymentMethodInput,
} from "./payment-methods.schema";

/**
 * Payment methods (contract v1.4 §11). secretKey and hmac are encrypted at rest
 * and write-only: responses carry hasSecretKey / hasHmac. Only one method can
 * be the default: the unique default_slot column guarantees it, and a save that
 * lost a race (P2002 on default_slot) is retried with the other default cleared.
 */

/** Super admin object (§11.3): never secretKey or hmac. */
export function formatPaymentMethod(m: PaymentMethod) {
  return {
    id: m.id,
    name: m.name,
    nameAr: m.nameAr,
    logo: fileStorage.getPublicUrl(m.logo),
    type: m.type,
    isActive: m.isActive,
    isDefault: m.type === "integration" ? m.isDefault : false,
    environment: m.environment,
    publicKey: m.publicKey,
    integrationId: m.integrationId,
    callbackUrl: m.callbackUrl,
    hasSecretKey: m.secretKeyEncrypted !== null && m.secretKeyEncrypted !== "",
    hasHmac: m.hmacEncrypted !== null && m.hmacEncrypted !== "",
    // Extensions: the API key is write-only; the screen shows whether one is stored.
    hasApiKey: m.apiKeyEncrypted !== null && m.apiKeyEncrypted !== "",
    redirectionUrl: m.redirectionUrl,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

/** Parent object (§11.5): no secrets, no callbackUrl, no has* flags. */
export function formatParentPaymentMethod(m: PaymentMethod) {
  const base = { id: m.id, name: m.name, nameAr: m.nameAr, logo: fileStorage.getPublicUrl(m.logo), type: m.type };
  if (m.type !== "integration") return base;
  return { ...base, publicKey: m.publicKey, integrationId: m.integrationId, environment: m.environment, isDefault: m.isDefault };
}

/** Decrypted gateway credentials of an integration method: in memory only, never returned or logged. */
export interface GatewayCredentials {
  methodId: string;
  secretKey: string;
  hmac: string;
  publicKey: string;
  integrationId: string;
  callbackUrl: string;
  environment: "test" | "live";
  /** Paymob account API key for the inquiry; null = the inquiry is skipped. */
  apiKey: string | null;
  redirectionUrl: string | null;
}

export function gatewayCredentials(m: PaymentMethod): GatewayCredentials {
  if (m.type !== "integration" || !m.secretKeyEncrypted || !m.hmacEncrypted || !m.publicKey || !m.integrationId || !m.callbackUrl || !m.environment) {
    throw new Error(`Payment method ${m.id} is not a complete integration method`);
  }
  return {
    methodId: m.id,
    secretKey: decryptSecret(m.secretKeyEncrypted),
    hmac: decryptSecret(m.hmacEncrypted),
    publicKey: m.publicKey,
    integrationId: m.integrationId,
    callbackUrl: m.callbackUrl,
    environment: m.environment,
    apiKey: m.apiKeyEncrypted ? decryptSecret(m.apiKeyEncrypted) : null,
    redirectionUrl: m.redirectionUrl,
  };
}

/** Only the stored HMAC of a method (callback check); null when it cannot be read. */
export function storedHmac(m: PaymentMethod): string | null {
  if (m.type !== "integration" || !m.hmacEncrypted) return null;
  try {
    return decryptSecret(m.hmacEncrypted);
  } catch {
    return null;
  }
}

/** The method's inquiry API key, or null (none stored, or unreadable). Read per call, never cached. */
export function storedApiKey(m: PaymentMethod): string | null {
  if (m.type !== "integration" || !m.apiKeyEncrypted) return null;
  try {
    return decryptSecret(m.apiKeyEncrypted);
  } catch {
    return null;
  }
}

const isDefaultSlotConflict = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError &&
  err.code === "P2002" &&
  // Prisma puts the index name in meta (target / driver adapter details) and the message.
  (JSON.stringify(err.meta ?? {}).includes("default_slot") || err.message.includes("default_slot"));

const MAX_DEFAULT_RETRIES = 5;

/** Runs a save; when two saves race for the default, the loser retries (it then clears the winner). */
async function withDefaultRetry<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(fn);
    } catch (err) {
      if (!isDefaultSlotConflict(err) || attempt >= MAX_DEFAULT_RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 5 * attempt));
    }
  }
}

function defaultFields(isDefault: boolean) {
  return isDefault ? { isDefault: true, defaultSlot: true } : { isDefault: false, defaultSlot: null };
}

export const paymentMethodsService = {
  async list(query: PaymentMethodListQuery) {
    const { page, limit, skip } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await paymentMethodsRepository.findMany({
      skip,
      take: limit,
      type: query.type,
      isActive: query.isActive,
    });
    return buildPaginatedResult(items.map(formatPaymentMethod), total, page, limit);
  },

  async getById(id: string) {
    const m = await paymentMethodsRepository.findById(id);
    if (!m) throw new NotFoundError("Payment method not found");
    return formatPaymentMethod(m);
  },

  async create(input: CreatePaymentMethodInput) {
    // Encrypt before any write: a missing key fails without leaving a file or a row.
    const secrets =
      input.type === "integration"
        ? {
            secretKeyEncrypted: encryptSecret(input.secretKey),
            hmacEncrypted: encryptSecret(input.hmac),
            apiKeyEncrypted: input.apiKey ? encryptSecret(input.apiKey) : null,
          }
        : { secretKeyEncrypted: null, hmacEncrypted: null, apiKeyEncrypted: null };
    const logo = input.logo ? await fileStorage.save("payment-methods", input.logo, "logo") : null;

    const base = { name: input.name, nameAr: input.nameAr, logo, type: input.type, isActive: input.isActive };
    const data: Prisma.PaymentMethodUncheckedCreateInput =
      input.type === "integration"
        ? {
            ...base,
            ...defaultFields(input.isDefault),
            environment: input.environment,
            ...secrets,
            publicKey: input.publicKey,
            integrationId: input.integrationId,
            callbackUrl: input.callbackUrl,
            redirectionUrl: input.redirectionUrl ?? null,
          }
        : { ...base, ...defaultFields(false), environment: null, ...secrets };

    try {
      const id = randomUUID();
      const created = await withDefaultRetry(async (tx) => {
        if (data.defaultSlot) await paymentMethodsRepository.clearOtherDefaults(tx, id);
        return paymentMethodsRepository.create(tx, { ...data, id });
      });
      return formatPaymentMethod(created);
    } catch (err) {
      if (logo) await fileStorage.delete(logo);
      throw err;
    }
  },

  async update(id: string, input: UpdatePaymentMethodInput) {
    const existing = await paymentMethodsRepository.findById(id);
    if (!existing) throw new NotFoundError("Payment method not found");

    if (input.type !== undefined && input.type !== existing.type) {
      throw new BadRequestError("Validation failed", [
        { field: "type", message: "type cannot be changed; create a new payment method instead" },
      ]);
    }
    if (existing.type === "manual") {
      const sent = GATEWAY_KEYS.filter((k) => input[k] !== undefined);
      if (sent.length > 0) {
        throw new BadRequestError(
          "Validation failed",
          sent.map((k) => ({ field: k, message: `${k} is not allowed for a manual payment method` }))
        );
      }
    }

    const data: Prisma.PaymentMethodUncheckedUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.nameAr !== undefined) data.nameAr = input.nameAr;
    if (input.isActive !== undefined) data.isActive = input.isActive;
    if (existing.type === "integration") {
      if (input.environment !== undefined) data.environment = input.environment;
      if (input.publicKey !== undefined) data.publicKey = input.publicKey;
      if (input.integrationId !== undefined) data.integrationId = input.integrationId;
      if (input.callbackUrl !== undefined) data.callbackUrl = input.callbackUrl;
      // Omitted or "" keeps the stored secret (§11.3).
      if (input.secretKey) data.secretKeyEncrypted = encryptSecret(input.secretKey);
      if (input.hmac) data.hmacEncrypted = encryptSecret(input.hmac);
      if (input.apiKey) data.apiKeyEncrypted = encryptSecret(input.apiKey);
      if (input.redirectionUrl !== undefined) data.redirectionUrl = input.redirectionUrl;
      if (input.isDefault !== undefined) Object.assign(data, defaultFields(input.isDefault));
    }

    // §0.6: omitted or null keeps the logo; a FileUpload replaces it (old file deleted after the save).
    const newLogo = input.logo ? await fileStorage.save("payment-methods", input.logo, "logo") : null;
    if (newLogo) data.logo = newLogo;

    let updated: PaymentMethod;
    try {
      updated = await withDefaultRetry(async (tx) => {
        if (data.defaultSlot === true) await paymentMethodsRepository.clearOtherDefaults(tx, id);
        return paymentMethodsRepository.update(tx, id, data);
      });
    } catch (err) {
      if (newLogo) await fileStorage.delete(newLogo);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
        throw new NotFoundError("Payment method not found");
      }
      throw err;
    }
    if (newLogo && existing.logo) await fileStorage.delete(existing.logo);
    return formatPaymentMethod(updated);
  },

  /** 409 while a payment in pending or processing uses it (processing: provisional). */
  async remove(id: string) {
    const existing = await paymentMethodsRepository.findById(id);
    if (!existing) throw new NotFoundError("Payment method not found");
    if ((await paymentMethodsRepository.countBlockingPayments(id)) > 0) {
      throw new ConflictError("Payment method is used by a pending payment and cannot be deleted");
    }
    await paymentMethodsRepository.delete(id);
    if (existing.logo) await fileStorage.delete(existing.logo);
    return {};
  },

  /** GET /api/parents/payment-methods: active only, no pagination. */
  async listForParents() {
    const items = await paymentMethodsRepository.listActive();
    return items.map(formatParentPaymentMethod);
  },

  /**
   * Gateway for a wallet charge: the default active integration method; if
   * there is no default but exactly one active integration method, that one;
   * otherwise 409 "No payment gateway is configured" (provisional).
   */
  async walletGateway(): Promise<PaymentMethod> {
    const active = await paymentMethodsRepository.listActiveIntegrations();
    const chosen = active.find((m) => m.isDefault) ?? (active.length === 1 ? active[0] : undefined);
    if (!chosen) throw new ConflictError("No payment gateway is configured");
    return chosen;
  },
};
