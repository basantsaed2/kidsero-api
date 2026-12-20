import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { driversService } from "../../../modules/drivers/drivers.service";
import { getOrgId } from "./context";

export const organizationDriverController = {
  list: handler(async (req, res) => {
    const data = await driversService.list(getOrgId(req), "driver", req.query);
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const data = await driversService.getById(getOrgId(req), "driver", req.params.id as string);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await driversService.create(getOrgId(req), "driver", req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await driversService.update(
      getOrgId(req),
      "driver",
      req.params.id as string,
      req.body
    );
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await driversService.remove(getOrgId(req), "driver", req.params.id as string);
    sendSuccess(res, data);
  }),
};
