import { NextFunction, Request, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "../errors/app-error";
import { PanelType } from "./auth.middleware";

export function requirePanel(expectedPanel: PanelType) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required"));
    }
    if (req.user.panel !== expectedPanel) {
      return next(new ForbiddenError("Access denied for this panel"));
    }
    next();
  };
}
