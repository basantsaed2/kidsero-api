import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError, ValidationErrorItem } from "../../core/errors/app-error";
import { adminsService } from "../admins/admins.service";
import { citiesService } from "../cities/cities.service";
import { countriesService } from "../countries/countries.service";
import { driversService } from "../drivers/drivers.service";
import { orgTypesService } from "../org-types/org-types.service";
import { organizationsService } from "../organizations/organizations.service";
import { pickupPointsService } from "../pickup-points/pickup-points.service";
import { studentsService } from "../students/students.service";
import { vehicleTypesService } from "../vehicle-types/vehicle-types.service";
import { vehiclesService } from "../vehicles/vehicles.service";
import { importRowSchemas as schemas } from "./imports.schema";

export interface ImportResult {
  created: number;
  /** row = position in `rows`, starting at 1. */
  failed: Array<{ row: number; errors: ValidationErrorItem[] }>;
}

/** A blank cell is the same as a missing column. */
function withoutBlanks(row: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).filter(([, v]) => v !== null && v !== undefined && !(typeof v === "string" && v.trim() === ""))
  );
}

function issuesToErrors(issues: z.core.$ZodIssue[], row: Record<string, unknown>): ValidationErrorItem[] {
  return issues.flatMap((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => ({ field: key, message: "Unknown column" }));
    }
    const field = issue.path.join(".") || "row";
    return [{ field, message: field in row || field === "row" ? issue.message : `${field} is required` }];
  });
}

function failureToErrors(err: unknown): ValidationErrorItem[] {
  if (err instanceof AppError) return err.errors.length > 0 ? err.errors : [{ field: "row", message: err.message }];
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    return [{ field: "row", message: "Record already exists" }];
  }
  // Rows before this one are already saved, so the report must still reach the
  // client. The log never holds the row: it can carry a password.
  console.error(`[import] row failed: ${err instanceof Error ? err.name : "error"}`);
  return [{ field: "row", message: "The row could not be saved, please try it again" }];
}

/**
 * Contract v1.6 §15: each row is validated and created on its own, one after
 * the other (so a duplicate inside the sheet is found), and a failed row never
 * stops the next ones.
 */
export async function importRows<S extends z.ZodType>(
  rows: unknown[],
  schema: S,
  create: (input: z.infer<S>) => Promise<unknown>
): Promise<ImportResult> {
  const result: ImportResult = { created: 0, failed: [] };
  for (const [index, raw] of rows.entries()) {
    const fail = (errors: ValidationErrorItem[]) => result.failed.push({ row: index + 1, errors });
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      fail([{ field: "row", message: "The row must be an object" }]);
      continue;
    }
    const row = withoutBlanks(raw);
    const parsed = schema.safeParse(row);
    if (!parsed.success) {
      fail(issuesToErrors(parsed.error.issues, row));
      continue;
    }
    try {
      await create(parsed.data);
      result.created++;
    } catch (err) {
      fail(failureToErrors(err));
    }
  }
  return result;
}

/** One entry per importable resource; every row goes through the normal create service. */
export const importsService = {
  // /api/organization
  students: (orgId: string, rows: unknown[]) => importRows(rows, schemas.students, (r) => studentsService.create(orgId, r)),
  drivers: (orgId: string, rows: unknown[]) => importRows(rows, schemas.drivers, (r) => driversService.create(orgId, "driver", r)),
  coordinators: (orgId: string, rows: unknown[]) =>
    importRows(rows, schemas.coordinators, (r) => driversService.create(orgId, "coordinator", r)),
  vehicles: (orgId: string, rows: unknown[]) => importRows(rows, schemas.vehicles, (r) => vehiclesService.create(orgId, r)),
  pickupPoints: (orgId: string, rows: unknown[]) =>
    importRows(rows, schemas.pickupPoints, (r) => pickupPointsService.create(orgId, r)),
  /** organizationId null = super admins. */
  admins: (orgId: string | null, rows: unknown[]) => importRows(rows, schemas.admins, (r) => adminsService.create(orgId, r)),

  // /api/superadmin
  countries: (rows: unknown[]) => importRows(rows, schemas.countries, (r) => countriesService.create(r)),
  cities: (rows: unknown[]) => importRows(rows, schemas.cities, (r) => citiesService.create(r)),
  orgTypes: (rows: unknown[]) => importRows(rows, schemas.orgTypes, (r) => orgTypesService.create(r)),
  vehicleTypes: (rows: unknown[]) => importRows(rows, schemas.vehicleTypes, (r) => vehicleTypesService.create(r)),
  organizations: (rows: unknown[]) => importRows(rows, schemas.organizations, (r) => organizationsService.create(r)),
};
