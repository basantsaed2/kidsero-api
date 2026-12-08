import { z } from "zod";
import { APP_TIMEZONE } from "../../config/constants";
import { addDays } from "../../modules/trips/trip-dates";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export const dateSchema = (field: string) =>
  z.string({ error: `${field} is required` }).regex(DATE, `${field} must be YYYY-MM-DD`).refine(isRealDate, `${field} is not a valid date`);

/** Offset (ms) of `timeZone` from UTC at `instant`. */
function offsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of 00:00 on `date` (YYYY-MM-DD) in `timeZone` (DST safe). */
export function localMidnightUtc(date: string, timeZone: string = APP_TIMEZONE): Date {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!);
  let t = guess - offsetMs(new Date(guess), timeZone);
  const second = offsetMs(new Date(t), timeZone);
  t = guess - second;
  return new Date(t);
}

/**
 * Inclusive date range (YYYY-MM-DD, APP_TIMEZONE days) → createdAt filter
 * { gte: start 00:00, lt: (end + 1 day) 00:00 }. Either side may be omitted.
 */
export function createdAtRange(startDate?: string, endDate?: string): { gte?: Date; lt?: Date } | undefined {
  if (!startDate && !endDate) return undefined;
  return {
    ...(startDate ? { gte: localMidnightUtc(startDate) } : {}),
    ...(endDate ? { lt: localMidnightUtc(addDays(endDate, 1)) } : {}),
  };
}

/** Refinement: endDate must not be before startDate. */
export function endNotBeforeStart(v: { startDate?: string | undefined; endDate?: string | undefined }): boolean {
  return !v.startDate || !v.endDate || v.endDate >= v.startDate;
}
