import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { updateZoneSchema, zoneListQuerySchema } from "../../../modules/zones/zones.schema";
import { organizationZoneController } from "../controllers/zone.controller";

const router = Router();

router.get("/", can("zones", "view"), validate({ query: zoneListQuerySchema }), organizationZoneController.list);
router.get("/:id", can("zones", "view"), organizationZoneController.getById);
router.put("/:id", can("zones", "update"), validate({ body: updateZoneSchema }), organizationZoneController.update);

export default router;
