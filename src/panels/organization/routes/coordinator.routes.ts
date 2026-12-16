import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createCoordinatorSchema,
  driverListQuerySchema,
  updateCoordinatorSchema,
} from "../../../modules/drivers/drivers.schema";
import { organizationCoordinatorController } from "../controllers/coordinator.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { organizationImportController, organizationTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("coordinators", "view"), validate({ query: driverListQuerySchema }), organizationCoordinatorController.list);
router.get("/template", can("coordinators", "create"), organizationTemplateController("coordinators"));
router.post("/import", can("coordinators", "create"), validate({ body: importBodySchema }), organizationImportController("coordinators"));
router.get("/:id", can("coordinators", "view"), organizationCoordinatorController.getById);
router.post("/", can("coordinators", "create"), validate({ body: createCoordinatorSchema }), organizationCoordinatorController.create);
router.put("/:id", can("coordinators", "update"), validate({ body: updateCoordinatorSchema }), organizationCoordinatorController.update);
router.delete("/:id", can("coordinators", "delete"), organizationCoordinatorController.remove);

export default router;
