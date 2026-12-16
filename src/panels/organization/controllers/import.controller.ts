import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendFile, sendSuccess } from "../../../core/utils/response";
import { importsService } from "../../../modules/imports/imports.service";
import { XLSX_MIME } from "../../../modules/imports/imports.workbook";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) throw new UnauthorizedError("Organization context required");
  return req.user.organizationId;
}

type OrgImport = "students" | "drivers" | "coordinators" | "vehicles" | "pickupPoints" | "admins";

/** GET /{resource}/template */
export const organizationTemplateController = (resource: OrgImport) =>
  handler(async (req, res) => {
    sendFile(res, await importsService.template(resource, getOrgId(req)), `${resource}-template.xlsx`, XLSX_MIME);
  });

/** POST /{resource}/import */
export const organizationImportController = (resource: OrgImport) =>
  handler(async (req, res) => {
    sendSuccess(res, await importsService.import(resource, getOrgId(req), req.body));
  });
