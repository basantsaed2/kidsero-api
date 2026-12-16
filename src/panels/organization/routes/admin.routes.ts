import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  adminListQuerySchema,
  createAdminSchema,
  updateAdminSchema,
} from "../../../modules/admins/admins.schema";
import { organizationAdminController } from "../controllers/admin.controller";
import { organizationImportController, organizationTemplateController } from "../controllers/import.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";

const router = Router();

router.get("/", can("admins", "view"), validate({ query: adminListQuerySchema }), organizationAdminController.list);
router.get("/template", can("admins", "create"), organizationTemplateController("admins"));
router.post("/import", can("admins", "create"), validate({ body: importBodySchema }), organizationImportController("admins"));
router.get("/:id", can("admins", "view"), organizationAdminController.getById);
router.post("/", can("admins", "create"), validate({ body: createAdminSchema }), organizationAdminController.create);
router.put("/:id", can("admins", "update"), validate({ body: updateAdminSchema }), organizationAdminController.update);
router.delete("/:id", can("admins", "delete"), organizationAdminController.remove);

export default router;
