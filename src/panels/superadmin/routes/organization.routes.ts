import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createOrganizationSchema,
  organizationListQuerySchema,
  updateOrganizationSchema,
} from "../../../modules/organizations/organizations.schema";
import { superadminOrganizationController } from "../controllers/organization.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { superadminImportController, superadminTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("organizations", "view"), validate({ query: organizationListQuerySchema }), superadminOrganizationController.list);
router.get("/template", can("organizations", "create"), superadminTemplateController("organizations"));
router.post("/import", can("organizations", "create"), validate({ body: importBodySchema }), superadminImportController("organizations"));
router.get("/:id", can("organizations", "view"), superadminOrganizationController.getById);
router.post("/", can("organizations", "create"), validate({ body: createOrganizationSchema }), superadminOrganizationController.create);
router.put("/:id", can("organizations", "update"), validate({ body: updateOrganizationSchema }), superadminOrganizationController.update);
router.delete("/:id", can("organizations", "delete"), superadminOrganizationController.remove);

export default router;
