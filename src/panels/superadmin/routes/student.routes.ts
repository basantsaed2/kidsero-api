import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { adminStudentListQuerySchema } from "../../../modules/students/students.schema";
import { superadminStudentController } from "../controllers/student.controller";

const router = Router();

router.get("/", can("students", "view"), validate({ query: adminStudentListQuerySchema }), superadminStudentController.list);

export default router;
