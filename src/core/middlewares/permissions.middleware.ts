import { NextFunction, Request, Response } from "express";
import { PermissionAction } from "../../config/constants";
import { ForbiddenError, UnauthorizedError } from "../errors/app-error";

export function can(resource: string, action: PermissionAction) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required"));
    }

    if (req.user.isFullAccess) {
      return next();
    }

    const matched = req.user.permissions.find((p) => p.name === resource);
    if (!matched || !matched.actions.includes(action)) {
      return next(
        new ForbiddenError(`You do not have permission to ${action} ${resource}`)
      );
    }

    next();
  };
}
