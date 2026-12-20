/**
 * Trip PUT Update Rule (contract §2.14 is silent on partial/active updates):
 * 1. Canceled trips cannot be updated (409).
 * 2. If any run is `inProgress` or `finished`, changing `frequency`, `repeatType`,
 *    `startDate`, or `rideType` is forbidden (409).
 * 3. Moving `endDate` before the last `inProgress`/`finished` run returns 409.
 *    Moving `endDate` earlier than existing `notStarted` runs marks those runs as
 *    `canceled` (never hard-deleted). Moving `endDate` later generates only the
 *    new runs after the last existing run's date.
 * 4. `driverId`, `coordinatorId`, `vehicleId`, `routeId`, `students`, `startTime`
 *    changes apply only to `notStarted` runs; `inProgress`, `finished`, and
 *    `canceled` runs are never modified (the repository applies this).
 *
 * planTripUpdate is pure (no database access): it checks rules 1–3 and returns
 * what to write. Driver, vehicle, route and student checks stay in the service.
 */
import { Prisma } from "@prisma/client";
import { ConflictError } from "../../core/errors/app-error";
import { toDecimal } from "../../core/utils/money";
import { addDays, enumerateDateRange } from "./trip-dates";
import { computeInitialRunDates, validateScheduleRules } from "./trip-schedule";
import { TripWithRelations } from "./trips.repository";
import { UpdateTripInput } from "./trips.schema";

export type ExistingTrip = Pick<
  TripWithRelations,
  "isCanceled" | "frequency" | "repeatType" | "startDate" | "endDate" | "rideType" | "runs"
>;

export interface TripUpdatePlan {
  /** Columns to write on the trip row (only what changes). */
  tripData: Prisma.TripUncheckedUpdateInput;
  /** The schedule changed: every notStarted run is canceled and newRunDates replace them. */
  cancelAllNotStarted: boolean;
  /** endDate moved earlier: notStarted runs after this date are canceled. */
  cancelNotStartedAfterDate: string | undefined;
  /** Runs to create (a new schedule, or the dates after the last run when endDate moved later). */
  newRunDates: string[] | undefined;
}

export function planTripUpdate(existing: ExistingTrip, input: UpdateTripInput, today: string): TripUpdatePlan {
  if (existing.isCanceled) {
    throw new ConflictError("Canceled trip cannot be updated");
  }

  const activeOrFinishedRuns = existing.runs.filter(
    (r) => r.status === "inProgress" || r.status === "finished"
  );
  const hasActiveOrFinished = activeOrFinishedRuns.length > 0;

  if (hasActiveOrFinished) {
    if (
      (input.frequency !== undefined && input.frequency !== existing.frequency) ||
      (input.repeatType !== undefined && input.repeatType !== existing.repeatType) ||
      (input.startDate !== undefined && input.startDate !== existing.startDate) ||
      (input.rideType !== undefined && input.rideType !== existing.rideType)
    ) {
      throw new ConflictError(
        "Cannot change frequency, repeatType, startDate, or rideType when runs are inProgress or finished"
      );
    }
  }

  const nextFrequency = input.frequency ?? existing.frequency;
  const nextRepeatType =
    input.repeatType !== undefined
      ? input.repeatType
      : nextFrequency === "once"
        ? null
        : existing.repeatType;
  const nextStartDate = input.startDate ?? existing.startDate;
  const nextEndDate =
    input.endDate !== undefined
      ? input.endDate
      : nextFrequency === "once" || nextRepeatType === "unlimited"
        ? null
        : existing.endDate;

  validateScheduleRules({
    frequency: nextFrequency,
    repeatType: nextRepeatType,
    startDate: nextStartDate,
    endDate: nextEndDate,
  });

  if (nextEndDate && hasActiveOrFinished) {
    const lastLockedDate = activeOrFinishedRuns[activeOrFinishedRuns.length - 1]!.date;
    if (nextEndDate < lastLockedDate) {
      throw new ConflictError("Cannot move endDate before an inProgress or finished run");
    }
  }

  let cancelAllNotStarted = false;
  let cancelNotStartedAfterDate: string | undefined;
  let newRunDates: string[] | undefined;

  const scheduleStructureChanged =
    !hasActiveOrFinished &&
    (input.frequency !== undefined || input.repeatType !== undefined || input.startDate !== undefined);

  if (scheduleStructureChanged) {
    cancelAllNotStarted = true;
    newRunDates = computeInitialRunDates(
      nextFrequency,
      nextRepeatType ?? null,
      nextStartDate,
      nextEndDate ?? null,
      today
    );
  } else if (input.endDate !== undefined && nextEndDate !== existing.endDate) {
    if (nextEndDate && existing.endDate && nextEndDate < existing.endDate) {
      cancelNotStartedAfterDate = nextEndDate;
    } else if (nextEndDate && (!existing.endDate || nextEndDate > existing.endDate)) {
      const lastExistingDate = existing.runs[existing.runs.length - 1]?.date;
      const startNewFrom = lastExistingDate ? addDays(lastExistingDate, 1) : nextStartDate;
      newRunDates = enumerateDateRange(startNewFrom, nextEndDate);
    }
  }

  const tripData: Prisma.TripUncheckedUpdateInput = {};
  if (input.rideName !== undefined) tripData.rideName = input.rideName;
  if (input.rideNameAr !== undefined) tripData.rideNameAr = input.rideNameAr;
  if (input.rideType !== undefined) tripData.rideType = input.rideType;
  if (input.frequency !== undefined) tripData.frequency = input.frequency;
  if (input.repeatType !== undefined || nextFrequency === "once") {
    tripData.repeatType = nextRepeatType ?? null;
  }
  if (input.startDate !== undefined) tripData.startDate = input.startDate;
  if (input.endDate !== undefined || nextFrequency === "once" || nextRepeatType === "unlimited") {
    tripData.endDate = nextEndDate ?? null;
  }
  if (input.startTime !== undefined) tripData.startTime = input.startTime;
  if (input.driverId !== undefined) tripData.driverId = input.driverId;
  if (input.coordinatorId !== undefined) tripData.coordinatorId = input.coordinatorId;
  if (input.vehicleId !== undefined) tripData.vehicleId = input.vehicleId;
  if (input.routeId !== undefined) tripData.routeId = input.routeId;
  if (input.price !== undefined) tripData.price = toDecimal(input.price);

  return { tripData, cancelAllNotStarted, cancelNotStartedAfterDate, newRunDates };
}
