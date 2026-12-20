/**
 * Trips (contract §2.14). The schedule rules live in trip-schedule.ts and the
 * PUT rules in trip-update-rules.ts; this file loads, checks the referenced
 * entities and writes.
 */
import { RideType, TripStatus } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { moneyToNumber, toDecimal } from "../../core/utils/money";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { enumerateDateRange, getTodayDate } from "./trip-dates";
import { computeInitialRunDates, deriveTripStatus, validateScheduleRules } from "./trip-schedule";
import { planTripUpdate } from "./trip-update-rules";
import { tripsRepository, TripWithRelations } from "./trips.repository";
import { CreateTripInput, UpdateTripInput } from "./trips.schema";

/** All the school ever learns about a refused request (contract v1.7 §23). */
export const REMOVED_BY_PARENT_REASON = "The parent removed the student";

/**
 * price appears only on an Aboneh trip. A student waiting for a parent is listed
 * with status pendingParent; removedStudents are those a parent took off the trip.
 */
function formatTrip(trip: TripWithRelations, today: string) {
  const requests = trip.schoolBusRequests ?? [];
  const pending = requests.filter((r) => r.status === "pending");
  const onTrip = new Set([...trip.students.map((s) => s.student.id), ...pending.map((r) => r.student.id)]);
  const removedIds = new Set(
    requests.filter((r) => r.status === "rejected" && !onTrip.has(r.student.id)).map((r) => r.student.id)
  );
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
    ...(trip.price ? { price: moneyToNumber(trip.price) } : {}),
    students: [
      ...trip.students.map((s) => ({
        ...s.student,
        pickupPointId: s.pickupPointId ?? null,
        status: "seated" as const,
      })),
      ...pending.map((r) => ({
        ...r.student,
        pickupPointId: r.pickupPointId ?? null,
        status: "pendingParent" as const,
      })),
    ],
    removedStudents: [...removedIds].map((studentId) => ({
      studentId,
      status: "removed" as const,
      reason: REMOVED_BY_PARENT_REASON,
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
    /** Aboneh students are checked against their subscriptions, inside the transaction. */
    aboneh: boolean;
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

    if (!params.aboneh) {
      const foundIds = await tripsRepository.findStudentsInOrg(organizationId, studentIds);
      if (foundIds.length !== studentIds.length) {
        throw new BadRequestError("Validation failed", [
          { field: "students", message: "One or more students were not found in organization" },
        ]);
      }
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

/** Contract v1.7 §20: a school trip has no price; an Aboneh trip must have one. */
function assertPrice(price: number | undefined, opts: { aboneh: boolean; required: boolean }) {
  if (!opts.aboneh && price !== undefined) {
    throw new BadRequestError("Validation failed", [
      { field: "price", message: "price is not used on a school trip" },
    ]);
  }
  if (opts.aboneh && opts.required && price === undefined) {
    throw new BadRequestError("Validation failed", [{ field: "price", message: "price is required" }]);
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

  /** `aboneh`: the caller is an Aboneh organization (contract v1.7 §20). */
  async create(organizationId: string, input: CreateTripInput, aboneh = false) {
    assertPrice(input.price, { aboneh, required: true });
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
      aboneh,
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
      price: input.price === undefined ? null : toDecimal(input.price),
    });
    if (students.length > 0) kickPushDispatch(); // a schoolBusRequest may have been created

    return formatTrip(created, today);
  },

  /**
   * PUT: the rules (409s, canceled runs, new runs) are in planTripUpdate
   * (trip-update-rules.ts). Changes to driver, coordinator, vehicle, route,
   * students and startTime reach notStarted runs only (repository).
   */
  async update(organizationId: string, id: string, input: UpdateTripInput, aboneh = false) {
    assertPrice(input.price, { aboneh, required: false });
    const existing = await tripsRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Trip not found");

    const today = getTodayDate();
    const plan = planTripUpdate(existing, input, today);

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
      aboneh,
    });

    const updated = await tripsRepository.updateScheduleAndRuns(organizationId, id, {
      ...plan,
      students,
      driverIdForNotStarted: input.driverId,
      coordinatorIdForNotStarted: input.coordinatorId,
      runDriverId: input.driverId ?? existing.driver.id,
      runCoordinatorId:
        input.coordinatorId !== undefined ? input.coordinatorId : (existing.coordinator?.id ?? null),
      aboneh,
    });
    if (students) kickPushDispatch(); // a schoolBusRequest may have been created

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
