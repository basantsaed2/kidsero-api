import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { authService } from "../../../modules/auth/auth.service";

export const driverAuthController = {
  login: handler(async (req, res) => {
    const result = await authService.loginDriver(req.body);
    sendSuccess(res, result);
  }),

  logout: handler(async (req, res) => {
    if (!req.user) {
      throw new UnauthorizedError("Authentication required");
    }
    const result = await authService.logoutDriver(req.user.jti, req.user.exp);
    sendSuccess(res, result);
  }),
};
