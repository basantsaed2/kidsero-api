import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { updateDriverProfileSchema } from "../../../modules/drivers/driver-app.schema";
import { driverProfileController } from "../controllers/profile.controller";

const router = Router();

router.get("/", driverProfileController.get);
router.put("/", validate({ body: updateDriverProfileSchema }), driverProfileController.update);

export default router;
