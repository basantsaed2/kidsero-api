import { TripStatus } from "@prisma/client";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { dashboardService } from "../../../modules/dashboard/dashboard.service";

export const organizationDashboardController = {
  get: handler(async (req, res) => {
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
  }),
};
