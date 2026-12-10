import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { studentsAdminService } from "../../../modules/students/students-admin.service";
import { AdminStudentListQuery } from "../../../modules/students/students.schema";

export const superadminStudentController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await studentsAdminService.list((req.validatedQuery ?? req.query) as AdminStudentListQuery));
    } catch (err) {
      next(err);
    }
  },
};
