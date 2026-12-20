import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { driverAppService } from "../../../modules/drivers/driver-app.service";
import { getDriverContext } from "./context";

export const driverProfileController = {
  get: handler(async (req, res) => {
    const { userId } = getDriverContext(req);
    const data = await driverAppService.getProfile(userId);
    sendSuccess(res, data);
  }),

  update: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await driverAppService.updateProfile(organizationId, userId, req.body);
    sendSuccess(res, data);
  }),
};
