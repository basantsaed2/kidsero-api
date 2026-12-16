import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createVehicleTypeSchema,
  updateVehicleTypeSchema,
  vehicleTypeListQuerySchema,
} from "../../../modules/vehicle-types/vehicle-types.schema";
import { superadminVehicleTypeController } from "../controllers/vehicle-type.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { superadminImportController, superadminTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("vehicle_types", "view"), validate({ query: vehicleTypeListQuerySchema }), superadminVehicleTypeController.list);
router.get("/template", can("vehicle_types", "create"), superadminTemplateController("vehicleTypes"));
router.post("/import", can("vehicle_types", "create"), validate({ body: importBodySchema }), superadminImportController("vehicleTypes"));
router.get("/:id", can("vehicle_types", "view"), superadminVehicleTypeController.getById);
router.post("/", can("vehicle_types", "create"), validate({ body: createVehicleTypeSchema }), superadminVehicleTypeController.create);
router.put("/:id", can("vehicle_types", "update"), validate({ body: updateVehicleTypeSchema }), superadminVehicleTypeController.update);
router.delete("/:id", can("vehicle_types", "delete"), superadminVehicleTypeController.remove);

export default router;
