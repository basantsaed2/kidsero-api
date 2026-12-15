import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { importsService } from "../../../modules/imports/imports.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) throw new UnauthorizedError("Organization context required");
  return req.user.organizationId;
}

type OrgImport = "students" | "drivers" | "coordinators" | "vehicles" | "pickupPoints" | "admins";

/** POST /{resource}/import */
export const organizationImportController = (resource: OrgImport) =>
  handler(async (req, res) => {
    sendSuccess(res, await importsService[resource](getOrgId(req), req.body.rows));
  });
