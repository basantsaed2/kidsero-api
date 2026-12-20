import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { authService } from "../../../modules/auth/auth.service";
import { parentsService } from "../../../modules/parents/parents.service";
import { ParentLogoutInput } from "../../../modules/parents/parents.schema";

export const parentAuthController = {
  signup: handler(async (req, res) => {
    const data = await parentsService.signup(req.body);
    sendCreated(res, data);
  }),

  login: handler(async (req, res) => {
    const data = await authService.loginParent(req.body);
    sendSuccess(res, data);
  }),

  logout: handler(async (req, res) => {
    if (!req.user) {
      throw new UnauthorizedError("Authentication required");
    }
    // Extension: an optional fcmToken removes that device of this parent.
    const body = (req.body ?? {}) as ParentLogoutInput;
    if (body.fcmToken) {
      await parentsService.removeDevice(req.user.id, body.fcmToken);
    }
    const data = await authService.logoutParent(req.user.jti, req.user.exp);
    sendSuccess(res, data);
  }),
};
