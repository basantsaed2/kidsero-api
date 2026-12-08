import { Prisma } from "@prisma/client";
import { z } from "zod";

/**
 * Money rules (contract v1.3 §0.10): amounts are stored as DECIMAL(12,2),
 * computed with Prisma.Decimal or integer cents (never JS float arithmetic),
 * have at most 2 decimals, and are returned as JSON numbers.
 */

/** Largest value a DECIMAL(12,2) column can hold. */
export const MAX_MONEY = "9999999999.99";

const MONEY_TEXT = /^\d{1,10}(\.\d{1,2})?$/;

/**
 * True when a JSON number has at most 2 decimals and fits DECIMAL(12,2).
 * The check is done on the number's shortest decimal text, so a value such as
 * 0.1 + 0.2 (0.30000000000000004) is rejected instead of being rounded.
 */
export function isMoneyValue(n: number): boolean {
  if (!Number.isFinite(n) || n < 0) return false;
  const text = String(n);
  return MONEY_TEXT.test(text);
}

/** Zod schema for a money amount that must be greater than 0. */
export function positiveMoneySchema(field = "Amount") {
  return z
    .number({ error: `${field} must be a number` })
    .refine(isMoneyValue, `${field} must have at most 2 decimal places and fit 10 digits`)
    .refine((n) => n > 0, `${field} must be greater than 0`);
}

/** Converts a validated JSON amount to a Decimal without float arithmetic. */
export function toDecimal(n: number | string | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(typeof n === "number" ? String(n) : n);
}

/** Decimal → JSON number with 2 decimals (the response shape of every amount). */
export function moneyToNumber(d: Prisma.Decimal | number | string): number {
  return Number(new Prisma.Decimal(d as Prisma.Decimal.Value).toFixed(2));
}

/** Decimal amount → integer cents (piasters). Throws if the value has more than 2 decimals. */
export function toCents(d: Prisma.Decimal | number | string): number {
  const cents = new Prisma.Decimal(d as Prisma.Decimal.Value).mul(100);
  if (!cents.isInteger()) throw new Error("Amount has more than 2 decimal places");
  const n = cents.toNumber();
  if (!Number.isSafeInteger(n)) throw new Error("Amount is too large");
  return n;
}

/** Same amount (compared exactly as decimals). */
export function sameMoney(
  a: Prisma.Decimal | number | string,
  b: Prisma.Decimal | number | string
): boolean {
  return new Prisma.Decimal(a as Prisma.Decimal.Value).equals(new Prisma.Decimal(b as Prisma.Decimal.Value));
}
