import { NextFunction, Request, Response } from "express";
import { TRANSFER_SENT_MESSAGE } from "../../../modules/transfers/transfers.service";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { isAboneh } from "../../../core/middlewares/org-kind.middleware";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { studentsService } from "../../../modules/students/students.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}

export const organizationStudentController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await studentsService.list(getOrgId(req), req.query, isAboneh(req));
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async searchExisting(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await studentsService.searchExisting(getOrgId(req), req.query);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async addExisting(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await studentsService.addExisting(getOrgId(req), req.body);
      if (result.kind === "transfer") {
        // Contract v1.3 §6.3: the student does not move until a parent accepts.
        res.status(201).json({ message: TRANSFER_SENT_MESSAGE, data: result.data });
        return;
      }
      sendSuccess(res, result.data, 201);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = req.params.id as string;
      const data = isAboneh(req)
        ? await studentsService.getSubscribedById(getOrgId(req), id)
        : await studentsService.getById(getOrgId(req), id);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await studentsService.create(getOrgId(req), req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await studentsService.update(getOrgId(req), req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await studentsService.remove(getOrgId(req), req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
