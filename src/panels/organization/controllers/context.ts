import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";

/** The organization id always comes from the JWT (never from the body or query). */
export function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}
