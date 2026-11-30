import { Frequency, Prisma, RepeatType, RideType, TripStatus } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { addDays, enumerateDateRange, getTodayDate } from "./trip-dates";
import { tripsRepository, TripWithRelations } from "./trips.repository";
import { CreateTripInput, UpdateTripInput } from "./trips.schema";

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

function formatTrip(trip: TripWithRelations, today: string) {
  return {
    id: trip.id,
    rideName: trip.rideName,
    rideNameAr: trip.rideNameAr ?? null,
    rideType: trip.rideType,
    frequency: trip.frequency,
    repeatType: trip.repeatType ?? null,
    startDate: trip.startDate,
    endDate: trip.endDate ?? null,
    startTime: trip.startTime,
    status: deriveTripStatus(trip, today),
    driver: trip.driver,
    coordinator: trip.coordinator ?? null,
    vehicle: trip.vehicle,
    route: trip.route,
    students: trip.students.map((s) => ({
      ...s.student,
      pickupPointId: s.pickupPointId ?? null,
    })),
  };
}

async function ensureUnlimitedRunsUpTo(
  organizationId: string,
  trip: TripWithRelations,
  targetDate: string
): Promise<TripWithRelations> {
  if (
    trip.isCanceled ||
    trip.frequency !== "repeat" ||
    trip.repeatType !== "unlimited" ||
    targetDate < trip.startDate
  ) {
    return trip;
  }

  const existingDates = new Set(trip.runs.map((r) => r.date));
  const allDates = enumerateDateRange(trip.startDate, targetDate);
  const missing = allDates.filter((d) => !existingDates.has(d));

  if (missing.length === 0) return trip;

  await tripsRepository.ensureRunsForDates(
    organizationId,
    trip.id,
    trip.driver.id,
    trip.coordinator?.id ?? null,
    missing
  );

  const refreshed = await tripsRepository.findById(organizationId, trip.id);
  return refreshed ?? trip;
}

async function validateTripEntities(
  organizationId: string,
  params: {
    driverId?: string | undefined;
    coordinatorId?: string | null | undefined;
    vehicleId?: string | undefined;
    routeId?: string | undefined;
    effectiveRouteId?: string | undefined;
    students?: Array<{ studentId: string; pickupPointId?: string | null | undefined }> | undefined;
  }
) {
  if (params.driverId !== undefined) {
    const driver = await tripsRepository.findDriverInOrg(organizationId, params.driverId, "driver");
    if (!driver) {
      throw new BadRequestError("Validation failed", [
        { field: "driverId", message: "Driver not found in organization" },
      ]);
    }
  }

  if (params.coordinatorId !== undefined && params.coordinatorId !== null) {
    const coordinator = await tripsRepository.findDriverInOrg(
      organizationId,
      params.coordinatorId,
      "coordinator"
    );
    if (!coordinator) {
      throw new BadRequestError("Validation failed", [
        { field: "coordinatorId", message: "Coordinator not found in organization" },
      ]);
    }
  }

  if (params.vehicleId !== undefined) {
    const vehicle = await tripsRepository.findVehicleInOrg(organizationId, params.vehicleId);
    if (!vehicle) {
      throw new BadRequestError("Validation failed", [
        { field: "vehicleId", message: "Vehicle not found in organization" },
      ]);
    }
  }

  if (params.routeId !== undefined) {
    const route = await tripsRepository.findRouteInOrg(organizationId, params.routeId);
    if (!route) {
      throw new BadRequestError("Validation failed", [
        { field: "routeId", message: "Route not found in organization" },
      ]);
    }
  }

  if (params.students !== undefined) {
    const studentIds = params.students.map((s) => s.studentId);
    const uniqueIds = new Set(studentIds);
    if (uniqueIds.size !== studentIds.length) {
      throw new BadRequestError("Validation failed", [
        { field: "students", message: "Duplicate studentId in students list" },
      ]);
    }

    const foundIds = await tripsRepository.findStudentsInOrg(organizationId, studentIds);
    if (foundIds.length !== studentIds.length) {
      throw new BadRequestError("Validation failed", [
        { field: "students", message: "One or more students were not found in organization" },
      ]);
    }

    const requestedPickupPointIds = params.students
      .map((s) => s.pickupPointId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    if (requestedPickupPointIds.length > 0 && params.effectiveRouteId) {
      const routePickupPointIds = new Set(
        await tripsRepository.findRoutePickupPointIds(organizationId, params.effectiveRouteId)
      );
      for (const ppId of requestedPickupPointIds) {
        if (!routePickupPointIds.has(ppId)) {
          throw new BadRequestError("Validation failed", [
            { field: "students", message: "pickupPointId does not belong to the trip's route" },
          ]);
        }
      }
    }
  }
}

export const tripsService = {
  async list(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const statusFilter =
      query.status === "notStarted" ||
      query.status === "inProgress" ||
      query.status === "finished" ||
      query.status === "canceled"
        ? (query.status as TripStatus)
        : undefined;
    const rideType =
      query.rideType === "morning" || query.rideType === "afternoon"
        ? (query.rideType as RideType)
        : undefined;
    const driverId = typeof query.driverId === "string" && query.driverId ? query.driverId : undefined;
    const vehicleId = typeof query.vehicleId === "string" && query.vehicleId ? query.vehicleId : undefined;
    const startDate = typeof query.startDate === "string" && query.startDate ? query.startDate : undefined;
    const endDate = typeof query.endDate === "string" && query.endDate ? query.endDate : undefined;

    const today = getTodayDate();

    const { items, total } = await tripsRepository.findMany(organizationId, {
      ...(statusFilter ? {} : { skip, take: limit }),
      search,
      rideType,
      driverId,
      vehicleId,
      startDate,
      endDate,
    });

    const syncedItems = await Promise.all(
      items.map((t) => ensureUnlimitedRunsUpTo(organizationId, t, today))
    );

    const formatted = syncedItems.map((t) => formatTrip(t, today));

    if (statusFilter) {
      const filtered = formatted.filter((t) => t.status === statusFilter);
      const paged = filtered.slice(skip, skip + limit);
      return buildPaginatedResult(paged, filtered.length, page, limit);
    }

    return buildPaginatedResult(formatted, total, page, limit);
  },

  async getById(organizationId: string, id: string) {
    const trip = await tripsRepository.findById(organizationId, id);
    if (!trip) throw new NotFoundError("Trip not found");

    const today = getTodayDate();
    const synced = await ensureUnlimitedRunsUpTo(organizationId, trip, today);
    return formatTrip(synced, today);
  },

  async create(organizationId: string, input: CreateTripInput) {
    validateScheduleRules({
      frequency: input.frequency,
      repeatType: input.repeatType ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
    });

    const students = input.students.map((s) => ({
      studentId: s.studentId,
      pickupPointId: s.pickupPointId ?? null,
    }));

    await validateTripEntities(organizationId, {
      driverId: input.driverId,
      coordinatorId: input.coordinatorId ?? null,
      vehicleId: input.vehicleId,
      routeId: input.routeId,
      effectiveRouteId: input.routeId,
      students,
    });

    const today = getTodayDate();
    const runDates = computeInitialRunDates(
      input.frequency,
      input.repeatType ?? null,
      input.startDate,
      input.endDate ?? null,
      today
    );

    const created = await tripsRepository.createWithRuns(organizationId, {
      rideName: input.rideName,
      rideNameAr: input.rideNameAr ?? null,
      rideType: input.rideType,
      frequency: input.frequency,
      repeatType: input.repeatType ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      startTime: input.startTime,
      driverId: input.driverId,
      coordinatorId: input.coordinatorId ?? null,
      vehicleId: input.vehicleId,
      routeId: input.routeId,
      students,
      runDates,
    });

    return formatTrip(created, today);
  },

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
   *    `canceled` runs are never modified.
   */
  async update(organizationId: string, id: string, input: UpdateTripInput) {
    const existing = await tripsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Trip not found");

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

    if (nextEndDate && activeOrFinishedRuns.length > 0) {
      const lastLockedDate = activeOrFinishedRuns[activeOrFinishedRuns.length - 1]!.date;
      if (nextEndDate < lastLockedDate) {
        throw new ConflictError(
          "Cannot move endDate before an inProgress or finished run"
        );
      }
    }

    const students = input.students
      ? input.students.map((s) => ({
          studentId: s.studentId,
          pickupPointId: s.pickupPointId ?? null,
        }))
      : undefined;

    await validateTripEntities(organizationId, {
      driverId: input.driverId,
      coordinatorId: input.coordinatorId,
      vehicleId: input.vehicleId,
      routeId: input.routeId,
      effectiveRouteId: input.routeId ?? existing.route.id,
      students,
    });

    const today = getTodayDate();
    let cancelAllNotStarted = false;
    let cancelNotStartedAfterDate: string | undefined;
    let newRunDates: string[] | undefined;

    const scheduleStructureChanged =
      !hasActiveOrFinished &&
      (input.frequency !== undefined ||
        input.repeatType !== undefined ||
        input.startDate !== undefined);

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

    const updated = await tripsRepository.updateScheduleAndRuns(organizationId, id, {
      tripData,
      students,
      driverIdForNotStarted: input.driverId,
      coordinatorIdForNotStarted: input.coordinatorId,
      cancelAllNotStarted,
      cancelNotStartedAfterDate,
      newRunDates,
      runDriverId: input.driverId ?? existing.driver.id,
      runCoordinatorId:
        input.coordinatorId !== undefined ? input.coordinatorId : (existing.coordinator?.id ?? null),
    });

    return formatTrip(updated, today);
  },

  async remove(organizationId: string, id: string) {
    const existing = await tripsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Trip not found");

    const hasInProgress = existing.runs.some((r) => r.status === "inProgress");
    if (hasInProgress) {
      throw new ConflictError("Cannot cancel a trip that is currently in progress");
    }

    await tripsRepository.cancelTrip(organizationId, id);
    return {};
  },
};
