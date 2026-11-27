import { NextFunction, Request, Response } from "express";
import { TripStatus } from "@prisma/client";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendSuccess } from "../../../core/utils/response";
import { dashboardService } from "../../../modules/dashboard/dashboard.service";

export const organizationDashboardController = {
  async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user?.organizationId) {
        throw new UnauthorizedError("Organization context required");
      }
      const data = await dashboardService.getOrganizationDashboard(
        req.user.organizationId,
        (req.validatedQuery ?? req.query) as {
          startDate?: string;
          endDate?: string;
          tripStatus?: TripStatus;
        }
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
