import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  cityListQuerySchema,
  createCitySchema,
  updateCitySchema,
} from "../../../modules/cities/cities.schema";
import { superadminCityController } from "../controllers/city.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { superadminImportController, superadminTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("cities", "view"), validate({ query: cityListQuerySchema }), superadminCityController.list);
router.get("/template", can("cities", "create"), superadminTemplateController("cities"));
router.post("/import", can("cities", "create"), validate({ body: importBodySchema }), superadminImportController("cities"));
router.get("/:id", can("cities", "view"), superadminCityController.getById);
router.post("/", can("cities", "create"), validate({ body: createCitySchema }), superadminCityController.create);
router.put("/:id", can("cities", "update"), validate({ body: updateCitySchema }), superadminCityController.update);
router.delete("/:id", can("cities", "delete"), superadminCityController.remove);

export default router;
