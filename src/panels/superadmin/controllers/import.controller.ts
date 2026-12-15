import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { importsService } from "../../../modules/imports/imports.service";

type SuperadminImport = "countries" | "cities" | "orgTypes" | "vehicleTypes" | "organizations" | "admins";

/** POST /{resource}/import */
export const superadminImportController = (resource: SuperadminImport) =>
  handler(async (req, res) => {
    const rows = req.body.rows as unknown[];
    sendSuccess(res, resource === "admins" ? await importsService.admins(null, rows) : await importsService[resource](rows));
  });
