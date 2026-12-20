/**
 * Trip schedule rules (contract §2.14): which frequency / repeatType / endDate
 * combinations are valid, which run dates a new trip gets, and the status a trip
 * shows. Pure functions: no database access.
 */
import { Frequency, RepeatType, TripStatus } from "@prisma/client";
import { BadRequestError } from "../../core/errors/app-error";
import { enumerateDateRange, getTodayDate } from "./trip-dates";

export function validateScheduleRules(params: {
  frequency: Frequency;
  repeatType: RepeatType | null | undefined;
  startDate: string;
  endDate: string | null | undefined;
}) {
  if (params.frequency === "once") {
    if (params.repeatType !== null && params.repeatType !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "repeatType", message: "repeatType must not be sent when frequency is once" },
      ]);
    }
    if (params.endDate !== null && params.endDate !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "endDate", message: "endDate must not be sent when frequency is once" },
      ]);
    }
    return;
  }

  // frequency === "repeat"
  if (!params.repeatType) {
    throw new BadRequestError("Validation failed", [
      { field: "repeatType", message: "repeatType is required when frequency is repeat" },
    ]);
  }

  if (params.repeatType === "limited") {
    if (!params.endDate) {
      throw new BadRequestError("Validation failed", [
        { field: "endDate", message: "endDate is required when repeatType is limited" },
      ]);
    }
    if (params.endDate < params.startDate) {
      throw new BadRequestError("Validation failed", [
        { field: "endDate", message: "endDate must be on or after startDate" },
      ]);
    }
  } else if (params.repeatType === "unlimited") {
    if (params.endDate !== null && params.endDate !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "endDate", message: "endDate must not be sent when repeatType is unlimited" },
      ]);
    }
  }
}

/**
 * Generates initial run dates on POST:
 * - once: single run on startDate.
 * - repeat + limited: all dates in [startDate, endDate] inclusive.
 * - repeat + unlimited: lazy generation strategy — generate from startDate up to
 *   max(startDate, today) on POST so today's run is immediately available, and
 *   generate future dates lazily on query/start (idempotent via unique [tripId, date]).
 */
export function computeInitialRunDates(
  frequency: Frequency,
  repeatType: RepeatType | null,
  startDate: string,
  endDate: string | null,
  today: string = getTodayDate()
): string[] {
  if (frequency === "once") {
    return [startDate];
  }
  if (repeatType === "limited" && endDate) {
    return enumerateDateRange(startDate, endDate);
  }
  // unlimited
  const upperBound = startDate > today ? startDate : today;
  return enumerateDateRange(startDate, upperBound);
}

export function deriveTripStatus(
  trip: {
    isCanceled: boolean;
    frequency: Frequency;
    runs: Array<{ date: string; status: TripStatus }>;
  },
  today: string = getTodayDate()
): TripStatus {
  if (trip.isCanceled) return "canceled";

  if (trip.frequency === "once") {
    return trip.runs[0]?.status ?? "notStarted";
  }

  const todayRun = trip.runs.find((r) => r.date === today);
  if (todayRun) return todayRun.status;

  const nextUpcoming = trip.runs.find((r) => r.date > today);
  if (nextUpcoming) return nextUpcoming.status;

  const latest = trip.runs[trip.runs.length - 1];
  return latest?.status ?? "notStarted";
}
