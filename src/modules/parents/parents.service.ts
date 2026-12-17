/**
 * Parent mobile app (contract v2 Part 4, `/api/parents`).
 *
 * The parent can read their children, today's trips and the stored
 * notifications. The parent can never start a trip, check a stop or edit a
 * student: this service only reads trip data.
 */
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { authService } from "../auth/auth.service";
import { getTodayDate } from "../trips/trip-dates";
import { prisma } from "../../prisma/client";
import { registerParentDevice, removeParentDevice } from "./parent-devices";
import { formatOrganizationBrand } from "../organizations/organization-brand";
import { ParentChildRow, ParentTodayRun, parentsRepository } from "./parents.repository";
import {
  AddChildrenInput,
  deviceFromAuthInput,
  ParentSignupInput,
  RegisterDeviceInput,
  SAME_ALTERNATIVE_PHONE_MESSAGE,
  UpdateParentProfileInput,
} from "./parents.schema";

function phoneTakenError() {
  return new ConflictError("Phone number already exists", [
    { field: "phone", message: "Phone number already exists" },
  ]);
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/** Student ids of the codes, in order. Unknown code → 400 with field `students`. */
async function resolveStudentCodes(codes: string[]): Promise<string[]> {
  const found = await parentsRepository.findStudentsByCodes(codes);
  const byCode = new Map(found.map((s) => [s.studentCode, s.id]));
  const unknown = codes.filter((c) => !byCode.has(c));
  if (unknown.length > 0) {
    throw new BadRequestError("Validation failed", [
      { field: "students", message: `Unknown student code: ${unknown.join(", ")}` },
    ]);
  }
  return codes.map((c) => byCode.get(c)!);
}

const alreadyLinkedError = () =>
  new ConflictError("Student code already linked to this parent", [
    { field: "students", message: "Student code already linked to this parent" },
  ]);

/** A leftover photo must not change the answer of a request that is already decided. */
async function deletePhotos(paths: string[]): Promise<void> {
  for (const path of paths) {
    try {
      await fileStorage.delete(path);
    } catch (err) {
      console.error(`[parents] could not delete a student photo: ${err instanceof Error ? err.message : "error"}`);
    }
  }
}

function formatProfile(parent: { id: string; name: string; phone: string; alternativePhone: string | null; image: string | null }) {
  return {
    id: parent.id,
    name: parent.name,
    phone: parent.phone,
    alternativePhone: parent.alternativePhone ?? null,
    image: fileStorage.getPublicUrl(parent.image),
  };
}

/** Builds one trip item of GET /home (contract v2 §4.6). `id` is the trip_run id. */
export function formatHomeTrip(run: ParentTodayRun) {
  const studentPickupPointId = run.trip.students[0]?.pickupPointId ?? null;

  // Started run → its snapshot; before the start → every route stop is pending.
  const stops =
    run.pickupPoints.length > 0
      ? run.pickupPoints.map((p) => ({
          id: p.pickupPointId,
          pickupPointName: p.pickupPoint.pickupPointName,
          pickupPointNameAr: p.pickupPoint.pickupPointNameAr ?? null,
          order: p.order,
          status: p.status,
          arrivedAt: p.arrivedAt ? p.arrivedAt.toISOString() : null,
          completedAt: p.completedAt ? p.completedAt.toISOString() : null,
        }))
      : run.trip.route.routePickupPoints.map((p) => ({
          id: p.pickupPointId,
          pickupPointName: p.pickupPoint.pickupPointName,
          pickupPointNameAr: p.pickupPoint.pickupPointNameAr ?? null,
          order: p.order,
          status: "pending" as const,
          arrivedAt: null,
          completedAt: null,
        }));

  const current =
    stops.find((s) => s.status === "arrived") ?? stops.find((s) => s.status === "approaching");

  return {
    id: run.id,
    rideName: run.trip.rideName,
    rideNameAr: run.trip.rideNameAr ?? null,
    rideType: run.trip.rideType,
    date: run.date,
    startTime: run.trip.startTime,
    status: run.status,
    // v1.3 §9.6: null until the driver marks this child.
    attendanceStatus: run.attendances?.[0]?.status ?? null,
    studentPickupPointId,
    currentPickupPointId: current?.id ?? null,
    pickupPoints: stops.map((s) => ({
      id: s.id,
      pickupPointName: s.pickupPointName,
      pickupPointNameAr: s.pickupPointNameAr,
      order: s.order,
      status: s.status,
      isStudentStop: studentPickupPointId !== null && s.id === studentPickupPointId,
      arrivedAt: s.arrivedAt,
      completedAt: s.completedAt,
    })),
  };
}

/** The organizations whose trips carry the child now: the school and any Aboneh (v1.7). */
function rideOrganizationIds(child: ParentChildRow): string[] {
  const aboneh = (child.abonehSubscriptions ?? []).map((s) => s.organizationId);
  return [...new Set([...(child.organizationId ? [child.organizationId] : []), ...aboneh])];
}

export const parentsService = {
  /** POST /signup — no child is linked here; the parent links them with POST /children. */
  async signup(input: ParentSignupInput) {
    if (await parentsRepository.findByPhone(input.phone)) {
      throw phoneTakenError();
    }

    const password = await bcrypt.hash(input.password, 10);
    try {
      const parent = await parentsRepository.create({
        name: input.name,
        phone: input.phone,
        alternativePhone: input.alternativePhone ?? null,
        password,
        device: deviceFromAuthInput(input),
      });
      return authService.issueParentSession(parent);
    } catch (err) {
      if (isUniqueViolation(err)) throw phoneTakenError();
      throw err;
    }
  },

  /** PUT /devices (extension): upsert by token; moves a token from another parent. */
  async registerDevice(parentId: string, input: RegisterDeviceInput) {
    await registerParentDevice(prisma, parentId, input);
    return {};
  },

  /** Logout with fcmToken (extension): deletes that device of THIS parent only. */
  async removeDevice(parentId: string, token: string) {
    await removeParentDevice(prisma, parentId, token);
  },

  async getProfile(parentId: string) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) throw new NotFoundError("Profile not found");
    return formatProfile(parent);
  },

  async updateProfile(parentId: string, input: UpdateParentProfileInput) {
    const existing = await parentsRepository.findById(parentId);
    if (!existing) throw new NotFoundError("Profile not found");

    if (input.phone !== undefined && input.phone !== existing.phone) {
      const taken = await parentsRepository.findByPhone(input.phone);
      if (taken && taken.id !== parentId) throw phoneTakenError();
    }

    // v1.6 §16: compared after the change, so editing either phone is checked.
    const nextAlternative = input.alternativePhone === undefined ? existing.alternativePhone : input.alternativePhone;
    if (
      (input.phone !== undefined || input.alternativePhone !== undefined) &&
      nextAlternative &&
      nextAlternative === (input.phone ?? existing.phone)
    ) {
      throw new BadRequestError("Validation failed", [
        { field: "alternativePhone", message: SAME_ALTERNATIVE_PHONE_MESSAGE },
      ]);
    }

    // Section 0.6: omit/null keeps the photo; a FileUpload replaces it (old file deleted).
    const nextImage = await replaceFileOnUpdate("parents", input.image, existing.image, "image");

    const data: Parameters<typeof parentsRepository.update>[1] = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.alternativePhone !== undefined) data.alternativePhone = input.alternativePhone;
    if (input.password !== undefined) data.password = await bcrypt.hash(input.password, 10);
    if (input.image !== undefined && input.image !== null) data.image = nextImage;

    try {
      const updated = await parentsRepository.update(parentId, data);
      return formatProfile(updated);
    } catch (err) {
      if (isUniqueViolation(err)) throw phoneTakenError();
      throw err;
    }
  },

  /** GET /children — placement fields come from the child's current organization. */
  async listChildren(parentId: string) {
    const children = await parentsRepository.findChildren(parentId);
    const today = getTodayDate();

    return Promise.all(
      children.map(async (c) => {
        let pickupPointId: string | null = null;
        const organizationIds = rideOrganizationIds(c);
        if (organizationIds.length > 0) {
          await parentsRepository.ensureTodayRuns(organizationIds, [c.id], today);
          pickupPointId = await parentsRepository.findTodayPickupPointId(
            organizationIds,
            c.id,
            today
          );
        }
        const inOrg = c.organizationId !== null && c.organization !== null;
        return {
          id: c.id,
          name: c.name,
          studentCode: c.studentCode,
          image: fileStorage.getPublicUrl(c.studentImage),
          grade: inOrg ? c.grade : null,
          classroom: inOrg ? c.classroom : null,
          organizationName: inOrg ? c.organization!.name : null,
          organizationNameAr: inOrg ? c.organization!.nameAr : null,
          organization: c.organization && formatOrganizationBrand(c.organization),
          pickupPointId,
        };
      })
    );
  },

  /**
   * POST /children — 400 unknown code or bad photo, 409 already linked; returns
   * the full list. Each photo becomes the student image (the one POST /pay/scan
   * shows) and replaces the previous one. Nothing is kept when one child fails.
   */
  async addChildren(parentId: string, input: AddChildrenInput) {
    const studentIds = await resolveStudentCodes(input.students.map((s) => s.studentCode));
    const already = await parentsRepository.findLinkedStudentIds(parentId, studentIds);
    if (already.length > 0) throw alreadyLinkedError();

    const saved: string[] = [];
    let replaced: string[];
    try {
      for (const [i, s] of input.students.entries()) {
        saved.push(await fileStorage.save("students", s.studentImage, `students.${i}.studentImage`));
      }
      replaced = await parentsRepository.linkChildren(
        parentId,
        studentIds.map((studentId, i) => ({ studentId, image: saved[i]! }))
      );
    } catch (err) {
      await deletePhotos(saved);
      if (isUniqueViolation(err)) throw alreadyLinkedError();
      throw err;
    }
    await deletePhotos(replaced);
    return parentsService.listChildren(parentId);
  },

  /** DELETE /children/{studentId} — unlinks only. */
  async removeChild(parentId: string, studentId: string) {
    const count = await parentsRepository.unlinkChild(parentId, studentId);
    if (count === 0) throw new NotFoundError("Child not found");
    return {};
  },

  /** GET /home — trips per child from the organizations the child rides with, optionally filtered by `date`. */
  async getHome(parentId: string, query?: { date?: string | undefined }) {
    const children = await parentsRepository.findChildren(parentId);
    const targetDate = query?.date;
    const ensureDate = targetDate ?? getTodayDate();

    const items = await Promise.all(
      children.map(async (c) => {
        let trips: ReturnType<typeof formatHomeTrip>[] = [];
        const organizationIds = rideOrganizationIds(c);
        if (organizationIds.length > 0) {
          await parentsRepository.ensureTodayRuns(organizationIds, [c.id], ensureDate);
          const runs = await parentsRepository.findTodayRunsForStudent(
            organizationIds,
            c.id,
            targetDate
          );
          trips = runs.map(formatHomeTrip);
        }
        return {
          id: c.id,
          name: c.name,
          studentCode: c.studentCode,
          image: fileStorage.getPublicUrl(c.studentImage),
          // The child's school, also when the trips are of an Aboneh organization.
          organization: c.organization && formatOrganizationBrand(c.organization),
          trips,
        };
      })
    );

    return { children: items };
  },

  /** GET /notifications — own notifications only; unlinked studentId → 404. */
  async listNotifications(parentId: string, query: Record<string, unknown>) {
    const { page, limit, skip } = parsePagination(query);
    const studentId =
      typeof query.studentId === "string" && query.studentId ? query.studentId : undefined;

    if (studentId && !(await parentsRepository.isLinked(parentId, studentId))) {
      throw new NotFoundError("Child not found");
    }

    const { items, total } = await parentsRepository.findNotifications(parentId, {
      studentId,
      skip,
      take: limit,
    });

    const orders = await parentsRepository.findRunStopOrders(
      items.flatMap((n) =>
        n.runId && n.pickupPointId ? [{ runId: n.runId, pickupPointId: n.pickupPointId }] : []
      )
    );
    const orderOf = new Map(orders.map((o) => [`${o.runId}:${o.pickupPointId}`, o.order]));

    return buildPaginatedResult(
      items.map((n) => ({
        id: n.id,
        alertType: n.alertType,
        studentId: n.studentId,
        // Null for a payment notification (paymentApproved / paymentRejected, extension).
        studentName: n.student?.name ?? null,
        tripId: n.runId ?? null,
        rideName: n.trip?.rideName ?? null,
        rideNameAr: n.trip?.rideNameAr ?? null,
        pickupPointId: n.pickupPointId ?? null,
        pickupPointName: n.pickupPoint?.pickupPointName ?? null,
        pickupPointNameAr: n.pickupPoint?.pickupPointNameAr ?? null,
        // No stop (transfer, or attendance of a child without a stop) → null.
        order:
          n.runId && n.pickupPointId ? (orderOf.get(`${n.runId}:${n.pickupPointId}`) ?? 0) : null,
        // v1.3 §9.8: the transfer request id for transferRequest, else null.
        referenceId: n.referenceId ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
      total,
      page,
      limit
    );
  },
};
