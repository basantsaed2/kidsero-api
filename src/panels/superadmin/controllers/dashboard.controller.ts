import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { dashboardService } from "../../../modules/dashboard/dashboard.service";

export const superadminDashboardController = {
  get: handler(async (req, res) => {
    const data = await dashboardService.getSuperAdminDashboard(
      (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
    );
    sendSuccess(res, data);
  }),
};
