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
import { convertRow, loadOptions } from "./imports.cells";
import { importColumns, ImportResource } from "./imports.columns";
import { ImportBody, importRowSchemas as schemas } from "./imports.schema";
import { buildTemplate, readRows } from "./imports.workbook";

export interface ImportResult {
  created: number;
  /** row = position of the record, starting at 1. excelRow = its row number in an uploaded file. */
  failed: Array<{ row: number; excelRow?: number; errors: ValidationErrorItem[] }>;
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

type Creators = {
  [K in ImportResource]: (organizationId: string | null, row: z.infer<(typeof schemas)[K]>) => Promise<unknown>;
};

/** Organization resources: the controller always passes the organization of the token. */
const org = (organizationId: string | null) => organizationId as string;

/** Every row goes through the normal create service. */
const creators: Creators = {
  // /api/organization
  students: (o, r) => studentsService.create(org(o), r),
  drivers: (o, r) => driversService.create(org(o), "driver", r),
  coordinators: (o, r) => driversService.create(org(o), "coordinator", r),
  vehicles: (o, r) => vehiclesService.create(org(o), r),
  pickupPoints: (o, r) => pickupPointsService.create(org(o), r),
  /** null = super admins. */
  admins: (o, r) => adminsService.create(o, r),

  // /api/superadmin
  countries: (_o, r) => countriesService.create(r),
  cities: (_o, r) => citiesService.create(r),
  orgTypes: (_o, r) => orgTypesService.create(r),
  vehicleTypes: (_o, r) => vehicleTypesService.create(r),
  organizations: (_o, r) => organizationsService.create(r),
};

/**
 * Contract v1.6 §15: each row is validated and created on its own, one after
 * the other (so a duplicate inside the sheet is found), and a failed row never
 * stops the next ones.
 */
export async function importRows(
  resource: ImportResource,
  organizationId: string | null,
  rawRows: unknown[]
): Promise<ImportResult> {
  const columns = importColumns[resource];
  const schema: z.ZodType = schemas[resource];
  const create = creators[resource] as (organizationId: string | null, row: unknown) => Promise<unknown>;
  const rows = rawRows.map((raw) =>
    raw === null || typeof raw !== "object" || Array.isArray(raw) ? null : withoutBlanks(raw)
  );
  const options = await loadOptions(columns, organizationId, (c) => rows.some((row) => row && c.key in row));

  const result: ImportResult = { created: 0, failed: [] };
  for (const [index, input] of rows.entries()) {
    const fail = (errors: ValidationErrorItem[]) => result.failed.push({ row: index + 1, errors });
    if (!input) {
      fail([{ field: "row", message: "The row must be an object" }]);
      continue;
    }
    const { row, errors } = convertRow(columns, options, input);
    const parsed = schema.safeParse(row);
    if (!parsed.success || errors.length > 0) {
      fail([...errors, ...(parsed.success ? [] : issuesToErrors(parsed.error.issues, row))]);
      continue;
    }
    try {
      await create(organizationId, parsed.data);
      result.created++;
    } catch (err) {
      fail(failureToErrors(err));
    }
  }
  return result;
}

export const importsService = {
  /** GET /{resource}/template: an Excel sheet whose dropdowns hold the caller's current records. */
  async template(resource: ImportResource, organizationId: string | null): Promise<Buffer> {
    const columns = importColumns[resource];
    return buildTemplate(columns, await loadOptions(columns, organizationId));
  },

  /** POST /{resource}/import */
  async import(resource: ImportResource, organizationId: string | null, body: ImportBody): Promise<ImportResult> {
    if (!body.file) return importRows(resource, organizationId, body.rows ?? []);
    const sheet = await readRows(body.file.base64, importColumns[resource]);
    const result = await importRows(resource, organizationId, sheet.map((r) => r.values));
    return {
      created: result.created,
      failed: result.failed.map(({ row, errors }) => ({ row, excelRow: sheet[row - 1]!.excelRow, errors })),
    };
  },
};
