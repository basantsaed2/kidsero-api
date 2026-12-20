import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";

/** The driver (or coordinator) and organization ids always come from the JWT. */
export function getDriverContext(req: Request): { userId: string; organizationId: string } {
  if (!req.user?.id || !req.user.organizationId) {
    throw new UnauthorizedError("Driver context required");
  }
  return { userId: req.user.id, organizationId: req.user.organizationId };
}
