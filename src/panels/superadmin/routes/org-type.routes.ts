import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createOrgTypeSchema,
  orgTypeListQuerySchema,
  updateOrgTypeSchema,
} from "../../../modules/org-types/org-types.schema";
import { superadminOrgTypeController } from "../controllers/org-type.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { superadminImportController, superadminTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("organization_types", "view"), validate({ query: orgTypeListQuerySchema }), superadminOrgTypeController.list);
router.get("/template", can("organization_types", "create"), superadminTemplateController("orgTypes"));
router.post("/import", can("organization_types", "create"), validate({ body: importBodySchema }), superadminImportController("orgTypes"));
router.get("/:id", can("organization_types", "view"), superadminOrgTypeController.getById);
router.post("/", can("organization_types", "create"), validate({ body: createOrgTypeSchema }), superadminOrgTypeController.create);
router.put("/:id", can("organization_types", "update"), validate({ body: updateOrgTypeSchema }), superadminOrgTypeController.update);
router.delete("/:id", can("organization_types", "delete"), superadminOrgTypeController.remove);

export default router;
