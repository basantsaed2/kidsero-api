import { APP_TIMEZONE } from "../../config/constants";

/**
 * Returns today's date (YYYY-MM-DD) in the configured application timezone
 * (default: Africa/Cairo) using en-CA formatting to avoid local/UTC drift.
 */
export function getTodayDate(timeZone: string = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Adds `days` to a YYYY-MM-DD date string using UTC arithmetic so DST
 * transitions never shift the calendar date.
 */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map((n) => Number.parseInt(n, 10));
  const utcMs = Date.UTC(y!, m! - 1, d!) + days * 24 * 60 * 60 * 1000;
  return new Date(utcMs).toISOString().slice(0, 10);
}

/**
 * Generates an inclusive list of YYYY-MM-DD dates from startDate to endDate.
 */
export function enumerateDateRange(startDate: string, endDate: string): string[] {
  if (endDate < startDate) return [];
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}
