import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createZoneSchema,
  updateZoneSchema,
  zoneListQuerySchema,
} from "../../../modules/zones/zones.schema";
import { superadminZoneController } from "../controllers/zone.controller";

const router = Router();

router.get("/", can("zones", "view"), validate({ query: zoneListQuerySchema }), superadminZoneController.list);
router.get("/:id", can("zones", "view"), superadminZoneController.getById);
router.post("/", can("zones", "create"), validate({ body: createZoneSchema }), superadminZoneController.create);
router.put("/:id", can("zones", "update"), validate({ body: updateZoneSchema }), superadminZoneController.update);
router.delete("/:id", can("zones", "delete"), superadminZoneController.remove);

export default router;
