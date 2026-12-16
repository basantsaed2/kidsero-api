import { Prisma } from "@prisma/client";
import { ABONEH_ORG_TYPE_CODE } from "../../config/constants";

/** Schools only. A normal type has a null code, which a plain NOT would also drop in SQL. */
export const schoolOrganizationWhere = {
  orgType: { OR: [{ code: null }, { code: { not: ABONEH_ORG_TYPE_CODE } }] },
} satisfies Prisma.OrganizationWhereInput;

/**
 * Contract v1.7: a student may be in one school (students.organizationId) and,
 * at the same time, ride an Aboneh organization through an accepted
 * subscription. These conditions are the only definition of "rides with this
 * organization"; a school never has Aboneh subscriptions, so nothing changes
 * for schools.
 */

/** Students whose trips run in `organizationId`: placed in it, or subscribed to it. */
export function riderOfOrganizationWhere(organizationId: string): Prisma.StudentWhereInput {
  return {
    OR: [{ organizationId }, { abonehSubscriptions: { some: { organizationId, status: "accepted" } } }],
  };
}

/** Trips that still run today or later. */
export function openTripWhere(today: string): Prisma.TripWhereInput {
  return {
    isCanceled: false,
    OR: [
      { frequency: "once", startDate: { gte: today } },
      { frequency: "repeat", repeatType: "unlimited" },
      { frequency: "repeat", endDate: { gte: today } },
    ],
  };
}

/** Accepted subscriptions that still matter: on a trip that still runs, or from a ride offer. */
export function currentAbonehWhere(today: string): Prisma.AbonehSubscriptionWhereInput {
  return { status: "accepted", OR: [{ tripId: null }, { trip: openTripWhere(today) }] };
}

/** Kidsero's share of one accepted student payment (§19). Null for the fixed model. */
export function platformFeeOf(
  price: Prisma.Decimal,
  org: { billingModel: string | null; percentage: Prisma.Decimal | null }
): { feePercentage: Prisma.Decimal | null; platformFee: Prisma.Decimal | null } {
  if (org.billingModel !== "percentage" || org.percentage === null) {
    return { feePercentage: null, platformFee: null };
  }
  return {
    feePercentage: org.percentage,
    platformFee: price.mul(org.percentage).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
  };
}
