import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";

export const superadminAuthController = {
  login: handler(async (req, res) => {
    const result = await authService.loginSuperAdmin(req.body);
    sendSuccess(res, result);
  }),
};
