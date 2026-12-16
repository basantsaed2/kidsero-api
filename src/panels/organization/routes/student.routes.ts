import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { schoolOnly } from "../../../core/middlewares/org-kind.middleware";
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
import { organizationImportController, organizationTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("students", "view"), validate({ query: studentListQuerySchema }), organizationStudentController.list);
router.get("/existing", schoolOnly, can("students", "view"), validate({ query: existingStudentQuerySchema }), organizationStudentController.searchExisting);
router.post("/add-existing", schoolOnly, can("students", "create"), validate({ body: addExistingStudentSchema }), organizationStudentController.addExisting);
router.get("/template", schoolOnly, can("students", "create"), organizationTemplateController("students"));
router.post("/import", schoolOnly, can("students", "create"), validate({ body: importBodySchema }), organizationImportController("students"));
router.get("/:id", can("students", "view"), organizationStudentController.getById);
router.post("/", schoolOnly, can("students", "create"), validate({ body: createStudentSchema }), organizationStudentController.create);
router.put("/:id", schoolOnly, can("students", "update"), validate({ body: updateStudentSchema }), organizationStudentController.update);
router.delete("/:id", schoolOnly, can("students", "delete"), organizationStudentController.remove);

export default router;
