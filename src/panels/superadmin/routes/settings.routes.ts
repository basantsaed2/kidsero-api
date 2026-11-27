import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createSettingsSchema,
  updateSettingsSchema,
} from "../../../modules/settings/settings.schema";
import { superadminSettingsController } from "../controllers/settings.controller";

const router = Router();

router.get("/", can("settings", "view"), superadminSettingsController.get);
router.post("/", can("settings", "create"), validate({ body: createSettingsSchema }), superadminSettingsController.create);
router.put("/", can("settings", "update"), validate({ body: updateSettingsSchema }), superadminSettingsController.update);
router.delete("/", can("settings", "delete"), superadminSettingsController.reset);

export default router;
