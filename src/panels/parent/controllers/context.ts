import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";

/** The parent id always comes from the JWT (never from the body or query). */
export function getParentId(req: Request): string {
  if (!req.user?.id || req.user.panel !== "parent") {
    throw new UnauthorizedError("Parent context required");
  }
  return req.user.id;
}
