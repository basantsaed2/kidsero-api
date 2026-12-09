import { Payment } from "@prisma/client";
import { PAYMOB_API_ORIGIN, PAYMOB_UNIFIED_CHECKOUT_PAGE } from "../../config/constants";
import { AppError } from "../../core/errors/app-error";
import { toCents } from "../../core/utils/money";
import { prisma } from "../../prisma/client";
import { getPaymobClient } from "../../services/paymob";
import { GatewayCredentials } from "../payment-methods/payment-methods.service";

/**
 * Starts a gateway payment (Paymob Intention API) with the credentials of ONE
 * integration method (contract v1.4 §11.3), read from the database and
 * decrypted in memory by the caller for THIS call (never cached), so a change
 * in the settings screen applies to the next payment without a restart.
 * The payment row already exists in "processing"; a gateway failure marks it
 * "failed" and answers 502. Never logs a credential or a response body.
 */

/** Billing data required by the Intention API. Parents have no email in the contract (provisional placeholder). */
export function billingFor(parent: { id: string; name: string; phone: string }) {
  const parts = parent.name.trim().split(/\s+/);
  const firstName = parts[0] || "Parent";
  const lastName = parts.slice(1).join(" ") || firstName;
  return {
    firstName,
    lastName,
    email: `parent-${parent.id}@no-email.kidsero.invalid`,
    phoneNumber: parent.phone,
  };
}

/** What the app needs to open the gateway (additive keys, v1.4 §11.5). Never the secret key or HMAC. */
export interface GatewayCheckout {
  paymentMethodId: string;
  publicKey: string;
  integrationId: string;
  environment: "test" | "live";
  clientSecret: string;
  checkoutUrl: string;
}

function integrationIdValue(id: string): number | string {
  return /^\d+$/.test(id) ? Number(id) : id;
}

export async function startGatewayPayment(
  creds: GatewayCredentials,
  payment: Payment,
  parent: { id: string; name: string; phone: string },
  itemName: string
): Promise<GatewayCheckout> {
  let intention;
  try {
    intention = await getPaymobClient().createIntention(
      {
        baseUrl: PAYMOB_API_ORIGIN,
        secretKey: creds.secretKey,
        integrationIds: [integrationIdValue(creds.integrationId)],
        notificationUrl: creds.callbackUrl,
        redirectionUrl: creds.redirectionUrl ?? "",
      },
      {
        amountCents: toCents(payment.amount),
        currency: "EGP",
        specialReference: payment.id,
        itemName,
        billing: billingFor(parent),
      }
    );
  } catch (err) {
    await prisma.payment.updateMany({ where: { id: payment.id, status: "processing" }, data: { status: "failed" } });
    console.warn(`[payments] gateway intention failed for payment ${payment.id}: ${err instanceof Error ? err.message : "error"}`);
    throw new AppError(502, "Payment provider is unavailable, please try again");
  }

  if (intention.orderId) {
    await prisma.payment.update({ where: { id: payment.id }, data: { paymobOrderId: intention.orderId } });
  }

  const url = new URL(PAYMOB_UNIFIED_CHECKOUT_PAGE);
  url.searchParams.set("publicKey", creds.publicKey);
  url.searchParams.set("clientSecret", intention.clientSecret);
  return {
    paymentMethodId: creds.methodId,
    publicKey: creds.publicKey,
    integrationId: creds.integrationId,
    environment: creds.environment,
    clientSecret: intention.clientSecret,
    checkoutUrl: url.toString(),
  };
}
