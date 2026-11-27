import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createVehicleSchema,
  updateVehicleSchema,
  vehicleListQuerySchema,
} from "../../../modules/vehicles/vehicles.schema";
import { organizationVehicleController } from "../controllers/vehicle.controller";

const router = Router();

router.get("/", can("vehicles", "view"), validate({ query: vehicleListQuerySchema }), organizationVehicleController.list);
router.get("/:id", can("vehicles", "view"), organizationVehicleController.getById);
router.post("/", can("vehicles", "create"), validate({ body: createVehicleSchema }), organizationVehicleController.create);
router.put("/:id", can("vehicles", "update"), validate({ body: updateVehicleSchema }), organizationVehicleController.update);
router.delete("/:id", can("vehicles", "delete"), organizationVehicleController.remove);

export default router;
