import bcrypt from "bcryptjs";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { publishRealtime } from "../../core/events/realtime-events";
import { publishTripStatus } from "../realtime/trip-realtime.service";
import { buildAttendanceEvents } from "../attendance/attendance.service";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { enumerateDateRange, getTodayDate } from "../trips/trip-dates";
import { formatOrganizationBrand } from "../organizations/organization-brand";
import { driverAppRepository } from "./driver-app.repository";
import { kickPushDispatch } from "../../services/notifications/push-dispatcher";
import { UpdateDriverProfileInput } from "./driver-app.schema";

function formatProfile(driver: {
  id: string;
  name: string;
  phone: string;
  nationalId: string;
  driverImage: string | null;
  type: "driver" | "coordinator";
  organization: Parameters<typeof formatOrganizationBrand>[0];
}) {
  return {
    id: driver.id,
    name: driver.name,
    phone: driver.phone,
    nationalId: driver.nationalId,
    image: fileStorage.getPublicUrl(driver.driverImage),
    role: driver.type,
    organizationName: driver.organization.name,
    organization: formatOrganizationBrand(driver.organization),
  };
}

export const driverAppService = {
  async getProfile(driverId: string) {
    const driver = await driverAppRepository.findProfile(driverId);
    if (!driver) throw new NotFoundError("Profile not found");
    return formatProfile(driver);
  },

  async updateProfile(
    organizationId: string,
    driverId: string,
    input: UpdateDriverProfileInput
  ) {
    const existing = await driverAppRepository.findProfile(driverId);
    if (!existing || existing.organizationId !== organizationId) {
      throw new NotFoundError("Profile not found");
    }

    if (input.phone !== undefined && input.phone !== existing.phone) {
      const phoneTaken = await driverAppRepository.findByPhoneGlobal(input.phone);
      if (phoneTaken && phoneTaken.id !== driverId) {
        throw new ConflictError("Phone number already exists", [
          { field: "phone", message: "Phone number already exists" },
        ]);
      }
    }

    const nextImage = await replaceFileOnUpdate(
      "drivers",
      input.image,
      existing.driverImage,
      "image"
    );

    const updateData: Parameters<typeof driverAppRepository.updateProfile>[2] = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.phone !== undefined) updateData.phone = input.phone;
    if (input.password !== undefined) {
      updateData.password = await bcrypt.hash(input.password, 10);
    }
    if (input.image !== undefined && input.image !== null) {
      updateData.driverImage = nextImage;
    }

    const updated = await driverAppRepository.updateProfile(organizationId, driverId, updateData);
    return formatProfile(updated);
  },

  async listTrips(
    organizationId: string,
    userId: string,
    query: { startDate?: string | undefined; endDate?: string | undefined }
  ) {
    const today = getTodayDate();
    const targetEnd = query.endDate && query.endDate > today ? query.endDate : today;

    // Lazily generate missing runs for unlimited-repeat trips up to targetEnd (default: today)
    const unlimitedTrips = await driverAppRepository.findUnlimitedTripsForUser(
      organizationId,
      userId
    );

    const rowsToCreate: Array<{
      tripId: string;
      date: string;
      driverId: string;
      coordinatorId: string | null;
    }> = [];

    for (const t of unlimitedTrips) {
      if (targetEnd < t.startDate) continue;
      const existingDates = new Set(t.runs.map((r) => r.date));
      const allDates = enumerateDateRange(t.startDate, targetEnd);
      for (const date of allDates) {
        if (!existingDates.has(date)) {
          rowsToCreate.push({
            tripId: t.id,
            date,
            driverId: t.driverId,
            coordinatorId: t.coordinatorId,
          });
        }
      }
    }

    if (rowsToCreate.length > 0) {
      await driverAppRepository.createRunsIdempotent(organizationId, rowsToCreate);
    }

    const runs = await driverAppRepository.findActiveRunsForUser(organizationId, userId, query);

    return runs.map((run) => ({
      id: run.id,
      rideName: run.trip.rideName,
      rideNameAr: run.trip.rideNameAr ?? null,
      rideType: run.trip.rideType,
      date: run.date,
      startTime: run.trip.startTime,
      status: run.status,
      routeName: run.trip.route.routeName,
      routeNameAr: run.trip.route.routeNameAr ?? null,
      vehicle: run.trip.vehicle,
      studentsCount: run.trip._count.students,
    }));
  },

  async getTripDetail(organizationId: string, userId: string, runId: string) {
    const run = await driverAppRepository.findRunDetailForUser(organizationId, userId, runId);
    if (!run) throw new NotFoundError("Trip not found");

    const pickupPoints =
      run.pickupPoints.length > 0
        ? run.pickupPoints.map((rp) => ({
            id: rp.pickupPoint.id,
            pickupPointName: rp.pickupPoint.pickupPointName,
            pickupPointNameAr: rp.pickupPoint.pickupPointNameAr ?? null,
            address: rp.pickupPoint.address,
            addressAr: rp.pickupPoint.addressAr ?? null,
            lat: rp.pickupPoint.lat,
            lng: rp.pickupPoint.lng,
            order: rp.order,
            status: rp.status,
            arrivedAt: rp.arrivedAt ? rp.arrivedAt.toISOString() : null,
            completedAt: rp.completedAt ? rp.completedAt.toISOString() : null,
          }))
        : run.trip.route.routePickupPoints.map((rp) => ({
            id: rp.pickupPoint.id,
            pickupPointName: rp.pickupPoint.pickupPointName,
            pickupPointNameAr: rp.pickupPoint.pickupPointNameAr ?? null,
            address: rp.pickupPoint.address,
            addressAr: rp.pickupPoint.addressAr ?? null,
            lat: rp.pickupPoint.lat,
            lng: rp.pickupPoint.lng,
            order: rp.order,
            status: "pending" as const,
            arrivedAt: null,
            completedAt: null,
          }));

    return {
      id: run.id,
      rideName: run.trip.rideName,
      rideNameAr: run.trip.rideNameAr ?? null,
      rideType: run.trip.rideType,
      date: run.date,
      startTime: run.trip.startTime,
      status: run.status,
      driver: run.driver,
      coordinator: run.coordinator ?? null,
      vehicle: run.trip.vehicle,
      route: {
        id: run.trip.route.id,
        routeName: run.trip.route.routeName,
        routeNameAr: run.trip.route.routeNameAr ?? null,
        pickupPoints,
      },
      students: run.trip.students.map((ts) => ({
        id: ts.student.id,
        name: ts.student.name,
        studentCode: ts.student.studentCode,
        grade: ts.student.grade,
        classroom: ts.student.classroom,
        image: fileStorage.getPublicUrl(ts.student.studentImage),
        parentNum: ts.student.parentNum,
        pickupPointId: ts.pickupPointId ?? null,
      })),
    };
  },

  async startTrip(
    organizationId: string,
    userId: string,
    runId: string,
    studentIds?: readonly string[]
  ) {
    const run = await driverAppRepository.findRunBasicForUser(organizationId, userId, runId);
    if (!run) throw new NotFoundError("Trip not found");

    // Contract v1.3 §7.1 / §7.2: the start list belongs to afternoon trips only.
    const rideType = run.trip?.rideType;
    if (rideType === "morning" && studentIds !== undefined) {
      throw new BadRequestError("studentIds must not be sent on a morning trip", [
        { field: "studentIds", message: "studentIds must not be sent on a morning trip" },
      ]);
    }
    if (rideType === "afternoon" && studentIds === undefined) {
      throw new BadRequestError("studentIds is required on an afternoon trip", [
        { field: "studentIds", message: "studentIds is required on an afternoon trip" },
      ]);
    }

    if (run.status !== "notStarted") {
      throw new ConflictError("Trip cannot be started from its current status");
    }

    const activeOther = await driverAppRepository.findUserInProgressRun(organizationId, userId);
    if (activeOther) {
      throw new ConflictError("You already have another trip in progress");
    }

    const now = new Date();
    const { started, currentPickupPointId, attendance } =
      await driverAppRepository.startRunTransaction(
        organizationId,
        userId,
        runId,
        now,
        rideType === "afternoon" ? studentIds : undefined
      );

    if (!started) {
      throw new ConflictError("Trip cannot be started from its current status");
    }

    // Push delivery and realtime events run after the commit and can never fail the start.
    kickPushDispatch();
    if (attendance) {
      publishRealtime(
        buildAttendanceEvents(
          { id: runId, tripId: run.tripId, organizationId, rideType: "afternoon" },
          attendance
        )
      );
    }
    // Decision "trip:status on start/end": a morning start is about stop 1
    // (approaching); an afternoon start is not about one stop.
    publishTripStatus(
      runId,
      rideType === "morning" && currentPickupPointId
        ? { pickupPointId: currentPickupPointId, pickupPointStatus: "approaching" }
        : null
    );

    return {
      id: runId,
      status: "inProgress" as const,
      startedAt: now.toISOString(),
      currentPickupPointId,
    };
  },

  async endTrip(organizationId: string, userId: string, runId: string) {
    const run = await driverAppRepository.findRunBasicForUser(organizationId, userId, runId);
    if (!run) throw new NotFoundError("Trip not found");

    if (run.status !== "inProgress") {
      throw new ConflictError("Only an inProgress trip can be ended");
    }

    const now = new Date();
    const updatedCount = await driverAppRepository.endRunTransaction(
      organizationId,
      userId,
      runId,
      now
    );

    if (updatedCount === 0) {
      throw new ConflictError("Only an inProgress trip can be ended");
    }

    publishTripStatus(runId, null);

    return {
      id: runId,
      status: "finished" as const,
      endedAt: now.toISOString(),
    };
  },

  async getHistory(organizationId: string, userId: string, query: Record<string, unknown>) {
    const { page, limit, skip } = parsePagination(query);
    const startDate =
      typeof query.startDate === "string" && query.startDate ? query.startDate : undefined;
    const endDate = typeof query.endDate === "string" && query.endDate ? query.endDate : undefined;

    const { items, total } = await driverAppRepository.findHistoryRunsForUser(
      organizationId,
      userId,
      { skip, take: limit, startDate, endDate }
    );

    const formatted = items.map((run) => ({
      id: run.id,
      rideName: run.trip.rideName,
      rideNameAr: run.trip.rideNameAr ?? null,
      rideType: run.trip.rideType,
      date: run.date,
      status: run.status,
      startedAt: run.startedAt ? run.startedAt.toISOString() : null,
      endedAt: run.endedAt ? run.endedAt.toISOString() : null,
      studentsCount: run.trip._count.students,
    }));

    return buildPaginatedResult(formatted, total, page, limit);
  },
};
