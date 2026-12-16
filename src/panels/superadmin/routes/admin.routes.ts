import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  adminListQuerySchema,
  createAdminSchema,
  updateAdminSchema,
} from "../../../modules/admins/admins.schema";
import { superadminAdminController } from "../controllers/admin.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { superadminImportController, superadminTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("admins", "view"), validate({ query: adminListQuerySchema }), superadminAdminController.list);
router.get("/template", can("admins", "create"), superadminTemplateController("admins"));
router.post("/import", can("admins", "create"), validate({ body: importBodySchema }), superadminImportController("admins"));
router.get("/:id", can("admins", "view"), superadminAdminController.getById);
router.post("/", can("admins", "create"), validate({ body: createAdminSchema }), superadminAdminController.create);
router.put("/:id", can("admins", "update"), validate({ body: updateAdminSchema }), superadminAdminController.update);
router.delete("/:id", can("admins", "delete"), superadminAdminController.remove);

export default router;
