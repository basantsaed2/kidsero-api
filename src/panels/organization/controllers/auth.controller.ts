import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";

export const organizationAuthController = {
  login: handler(async (req, res) => {
    const result = await authService.loginOrganization(req.body);
    sendSuccess(res, result);
  }),
};
