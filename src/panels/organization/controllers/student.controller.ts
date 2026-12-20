import { TRANSFER_SENT_MESSAGE } from "../../../modules/transfers/transfers.service";
import { isAboneh } from "../../../core/middlewares/org-kind.middleware";
import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { studentsService } from "../../../modules/students/students.service";
import { getOrgId } from "./context";

export const organizationStudentController = {
  list: handler(async (req, res) => {
    const data = await studentsService.list(getOrgId(req), req.query, isAboneh(req));
    sendSuccess(res, data);
  }),

  searchExisting: handler(async (req, res) => {
    const data = await studentsService.searchExisting(getOrgId(req), req.query);
    sendSuccess(res, data);
  }),

  addExisting: handler(async (req, res) => {
    const result = await studentsService.addExisting(getOrgId(req), req.body);
    if (result.kind === "transfer") {
      // Contract v1.3 §6.3: the student does not move until a parent accepts.
      res.status(201).json({ message: TRANSFER_SENT_MESSAGE, data: result.data });
      return;
    }
    sendSuccess(res, result.data, 201);
  }),

  getById: handler(async (req, res) => {
    const id = req.params.id as string;
    const data = isAboneh(req)
      ? await studentsService.getSubscribedById(getOrgId(req), id)
      : await studentsService.getById(getOrgId(req), id);
    sendSuccess(res, data);
  }),

  create: handler(async (req, res) => {
    const data = await studentsService.create(getOrgId(req), req.body);
    sendCreated(res, data);
  }),

  update: handler(async (req, res) => {
    const data = await studentsService.update(getOrgId(req), req.params.id as string, req.body);
    sendSuccess(res, data);
  }),

  remove: handler(async (req, res) => {
    const data = await studentsService.remove(getOrgId(req), req.params.id as string);
    sendSuccess(res, data);
  }),
};
