import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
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
      const data = await studentsService.list(getOrgId(req), req.query);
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
      const data = await studentsService.addExisting(getOrgId(req), req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await studentsService.getById(getOrgId(req), req.params.id as string);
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
