import { NextFunction, Request, Response } from "express";
import { PermissionAction } from "../../config/constants";
import { ForbiddenError, UnauthorizedError } from "../errors/app-error";
import type { AuthenticatedUser } from "./auth.middleware";

/** The rule behind can(): full access (owner / root role) or the action on the resource. */
export function hasPermission(
  user: Pick<AuthenticatedUser, "isFullAccess" | "permissions">,
  resource: string,
  action: PermissionAction
): boolean {
  if (user.isFullAccess) return true;
  const matched = user.permissions.find((p) => p.name === resource);
  return !!matched && matched.actions.includes(action);
}

export function can(resource: string, action: PermissionAction) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required"));
    }

    if (!hasPermission(req.user, resource, action)) {
      return next(
        new ForbiddenError(`You do not have permission to ${action} ${resource}`)
      );
    }

    next();
  };
}
