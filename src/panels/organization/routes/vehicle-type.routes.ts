import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { organizationVehicleTypeController } from "../controllers/vehicle-type.controller";

const router = Router();

router.get("/types", can("vehicles", "view"), organizationVehicleTypeController.listActive);

export default router;
