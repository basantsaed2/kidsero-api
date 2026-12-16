import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  countryListQuerySchema,
  createCountrySchema,
  updateCountrySchema,
} from "../../../modules/countries/countries.schema";
import { superadminCountryController } from "../controllers/country.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { superadminImportController, superadminTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("countries", "view"), validate({ query: countryListQuerySchema }), superadminCountryController.list);
router.get("/template", can("countries", "create"), superadminTemplateController("countries"));
router.post("/import", can("countries", "create"), validate({ body: importBodySchema }), superadminImportController("countries"));
router.get("/:id", can("countries", "view"), superadminCountryController.getById);
router.post("/", can("countries", "create"), validate({ body: createCountrySchema }), superadminCountryController.create);
router.put("/:id", can("countries", "update"), validate({ body: updateCountrySchema }), superadminCountryController.update);
router.delete("/:id", can("countries", "delete"), superadminCountryController.remove);

export default router;
