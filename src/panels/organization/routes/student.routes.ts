import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  addExistingStudentSchema,
  createStudentSchema,
  existingStudentQuerySchema,
  studentListQuerySchema,
  updateStudentSchema,
} from "../../../modules/students/students.schema";
import { organizationStudentController } from "../controllers/student.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { organizationImportController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("students", "view"), validate({ query: studentListQuerySchema }), organizationStudentController.list);
router.get("/existing", can("students", "view"), validate({ query: existingStudentQuerySchema }), organizationStudentController.searchExisting);
router.post("/add-existing", can("students", "create"), validate({ body: addExistingStudentSchema }), organizationStudentController.addExisting);
router.post("/import", can("students", "create"), validate({ body: importBodySchema }), organizationImportController("students"));
router.get("/:id", can("students", "view"), organizationStudentController.getById);
router.post("/", can("students", "create"), validate({ body: createStudentSchema }), organizationStudentController.create);
router.put("/:id", can("students", "update"), validate({ body: updateStudentSchema }), organizationStudentController.update);
router.delete("/:id", can("students", "delete"), organizationStudentController.remove);

export default router;
