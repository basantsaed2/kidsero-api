import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../core/utils/response";
import { attendanceService } from "../../../modules/attendance/attendance.service";
import { getParentId } from "./context";

/** Contract v1.3 §9.6 (no Pro check). */
export const parentAttendanceController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = (req.validatedQuery ?? req.query) as { studentId: string; date: string };
      sendSuccess(res, await attendanceService.listForParent(getParentId(req), q.studentId, q.date));
    } catch (err) {
      next(err);
    }
  },
};
