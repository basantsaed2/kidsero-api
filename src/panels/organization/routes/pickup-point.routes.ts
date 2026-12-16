import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createPickupPointSchema,
  pickupPointListQuerySchema,
  updatePickupPointSchema,
} from "../../../modules/pickup-points/pickup-points.schema";
import { organizationPickupPointController } from "../controllers/pickup-point.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { organizationImportController, organizationTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("pickup_points", "view"), validate({ query: pickupPointListQuerySchema }), organizationPickupPointController.list);
router.get("/template", can("pickup_points", "create"), organizationTemplateController("pickupPoints"));
router.post("/import", can("pickup_points", "create"), validate({ body: importBodySchema }), organizationImportController("pickupPoints"));
router.get("/:id", can("pickup_points", "view"), organizationPickupPointController.getById);
router.post("/", can("pickup_points", "create"), validate({ body: createPickupPointSchema }), organizationPickupPointController.create);
router.put("/:id", can("pickup_points", "update"), validate({ body: updatePickupPointSchema }), organizationPickupPointController.update);
router.delete("/:id", can("pickup_points", "delete"), organizationPickupPointController.remove);

export default router;
