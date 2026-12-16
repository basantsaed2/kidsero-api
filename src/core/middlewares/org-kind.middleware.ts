import { NextFunction, Request, Response } from "express";
import { ABONEH_ORG_TYPE_CODE } from "../../config/constants";
import { ForbiddenError } from "../errors/app-error";

/** Contract v1.7 §20: the logged-in organization is an Aboneh, not a school. */
export const isAboneh = (req: Request): boolean => req.user?.orgTypeCode === ABONEH_ORG_TYPE_CODE;

export function abonehOnly(req: Request, _res: Response, next: NextFunction): void {
  next(isAboneh(req) ? undefined : new ForbiddenError("Only an Aboneh organization can use this"));
}

export function schoolOnly(req: Request, _res: Response, next: NextFunction): void {
  next(isAboneh(req) ? new ForbiddenError("An Aboneh organization cannot use this") : undefined);
}
