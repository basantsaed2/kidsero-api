import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";
import { createAdminSchema } from "../admins/admins.schema";
import { createCitySchema } from "../cities/cities.schema";
import { createCountrySchema } from "../countries/countries.schema";
import { createCoordinatorSchema, createDriverSchema } from "../drivers/drivers.schema";
import { createOrgTypeSchema } from "../org-types/org-types.schema";
import { createOrganizationSchema } from "../organizations/organizations.schema";
import { createPickupPointSchema } from "../pickup-points/pickup-points.schema";
import { createStudentSchema } from "../students/students.schema";
import { createVehicleTypeSchema } from "../vehicle-types/vehicle-types.schema";
import { createVehicleSchema } from "../vehicles/vehicles.schema";

export const MAX_IMPORT_ROWS = 500;

const rowsSchema = z
  .array(z.unknown(), { error: "rows must be an array" })
  .min(1, "rows must not be empty")
  .max(MAX_IMPORT_ROWS, `At most ${MAX_IMPORT_ROWS} rows`);

/**
 * POST /{resource}/import body: `rows` (contract §15), or `file`, the filled
 * template as a FileUpload (extension). Each row is checked on its own later.
 */
export const importBodySchema = z
  .object({ rows: rowsSchema.optional(), file: fileUploadSchema.optional() })
  .superRefine((body, ctx) => {
    if (body.rows === undefined && body.file === undefined) {
      ctx.addIssue({ code: "custom", path: ["rows"], message: "Send rows or file" });
    } else if (body.rows !== undefined && body.file !== undefined) {
      ctx.addIssue({ code: "custom", path: ["file"], message: "Send rows or file, not both" });
    }
  });

export type ImportBody = z.infer<typeof importBodySchema>;

/**
 * Row rules: the create schema of the resource without its file keys, so an
 * import always follows the same rules as the create endpoint. Strict: the
 * contract columns are the only accepted names.
 */
export const importRowSchemas = {
  students: createStudentSchema.omit({ studentImage: true, parentNum2: true }).strict(),
  drivers: createDriverSchema.omit({ licenseImage: true, driverImage: true, nationalIdImage: true }).strict(),
  coordinators: createCoordinatorSchema.omit({ driverImage: true, nationalIdImage: true }).strict(),
  vehicles: createVehicleSchema.omit({ licenseImage: true, busImage: true }).strict(),
  pickupPoints: createPickupPointSchema.strict(),
  admins: createAdminSchema.strict(),
  countries: createCountrySchema.strict(),
  cities: createCitySchema.strict(),
  orgTypes: createOrgTypeSchema.strict(),
  vehicleTypes: createVehicleTypeSchema.strict(),
  organizations: createOrganizationSchema.omit({ logo: true }).strict(),
};
