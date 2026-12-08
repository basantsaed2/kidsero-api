import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";

export const financialAuthController = {
  /** POST /api/financial/login (contract v1.3 §8.1). */
  login: handler(async (req, res) => {
    sendSuccess(res, await authService.loginFinancial(req.body));
  }),

  /** POST /api/financial/logout: revokes this token (jti). */
  logout: handler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError("Authentication required");
    sendSuccess(res, await authService.logoutFinancial(req.user.jti, req.user.exp));
  }),
};
