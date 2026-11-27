import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { dashboardService } from "../../../modules/dashboard/dashboard.service";

export const superadminDashboardController = {
  async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await dashboardService.getSuperAdminDashboard(
        (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
