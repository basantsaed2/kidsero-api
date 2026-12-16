import { handler } from "../../../core/utils/handler";
import { sendFile, sendSuccess } from "../../../core/utils/response";
import { importsService } from "../../../modules/imports/imports.service";
import { XLSX_MIME } from "../../../modules/imports/imports.workbook";

type SuperadminImport = "countries" | "cities" | "orgTypes" | "vehicleTypes" | "organizations" | "admins";

/** GET /{resource}/template */
export const superadminTemplateController = (resource: SuperadminImport) =>
  handler(async (_req, res) => {
    sendFile(res, await importsService.template(resource, null), `${resource}-template.xlsx`, XLSX_MIME);
  });

/** POST /{resource}/import */
export const superadminImportController = (resource: SuperadminImport) =>
  handler(async (req, res) => {
    sendSuccess(res, await importsService.import(resource, null, req.body));
  });
