import { NextFunction, Request, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "../errors/app-error";
import { subscriptionsService } from "../../modules/subscriptions/subscriptions.service";
import { ProFeature } from "../../modules/subscriptions/subscriptions.repository";

export const PRO_PLAN_REQUIRED_MESSAGE = "Pro plan required";

/**
 * Pro plan gate (contract v1.3 §0.10): the calling parent needs an active
 * subscription (status active, today <= endDate in APP_TIMEZONE) that includes
 * the feature. Otherwise 403 "Pro plan required". Mount after requirePanel("parent").
 */
export function requireProPlan(feature: ProFeature) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user || req.user.panel !== "parent") {
        throw new UnauthorizedError("Parent context required");
      }
      const ok = await subscriptionsService.hasActiveFeature(req.user.id, feature);
      if (!ok) throw new ForbiddenError(PRO_PLAN_REQUIRED_MESSAGE);
      next();
    } catch (err) {
      next(err);
    }
  };
}
