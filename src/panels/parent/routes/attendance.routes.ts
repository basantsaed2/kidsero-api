import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { parentAttendanceQuerySchema } from "../../../modules/parents/parents.schema";
import { parentAttendanceController } from "../controllers/attendance.controller";

const router = Router();

router.get("/", validate({ query: parentAttendanceQuerySchema }), parentAttendanceController.list);

export default router;
