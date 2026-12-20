import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { settingsService } from "../../../modules/settings/settings.service";

export const superadminSettingsController = {
  get: handler(async (_req, res) => {
    const data = await settingsService.get();
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await settingsService.create(req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await settingsService.update(req.body);
    sendSuccess(res, data);
  }),

  reset: handler(async (_req, res) => {
    const data = await settingsService.reset();
    sendSuccess(res, data);
  }),
};
