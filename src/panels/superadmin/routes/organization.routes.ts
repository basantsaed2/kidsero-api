import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createOrganizationSchema,
  organizationListQuerySchema,
  updateOrganizationSchema,
} from "../../../modules/organizations/organizations.schema";
import { superadminOrganizationController } from "../controllers/organization.controller";

const router = Router();

router.get("/", can("organizations", "view"), validate({ query: organizationListQuerySchema }), superadminOrganizationController.list);
router.get("/:id", can("organizations", "view"), superadminOrganizationController.getById);
router.post("/", can("organizations", "create"), validate({ body: createOrganizationSchema }), superadminOrganizationController.create);
router.put("/:id", can("organizations", "update"), validate({ body: updateOrganizationSchema }), superadminOrganizationController.update);
router.delete("/:id", can("organizations", "delete"), superadminOrganizationController.remove);

export default router;
