import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { studentsAdminService } from "../../../modules/students/students-admin.service";
import { AdminStudentListQuery } from "../../../modules/students/students.schema";

export const superadminStudentController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await studentsAdminService.list((req.validatedQuery ?? req.query) as AdminStudentListQuery));
  }),
};
