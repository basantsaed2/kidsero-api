import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { registerDeviceSchema } from "../../../modules/parents/parents.schema";
import { parentDeviceController } from "../controllers/device.controller";

const router = Router();

// Extension (not in contract v2): upsert the FCM device of the logged-in parent.
router.put("/", validate({ body: registerDeviceSchema }), parentDeviceController.register);

export default router;
