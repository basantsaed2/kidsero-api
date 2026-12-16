import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { abonehOnly } from "../../../core/middlewares/org-kind.middleware";
import { idempotent } from "../../../core/middlewares/idempotency.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createDriverSchema,
  driverListQuerySchema,
  updateDriverSchema,
} from "../../../modules/drivers/drivers.schema";
import { organizationDriverController } from "../controllers/driver.controller";
import { addDriverRevenueSchema } from "../../../modules/driver-wallets/driver-wallets.service";
import { organizationAbonehController } from "../controllers/aboneh.controller";
import { importBodySchema } from "../../../modules/imports/imports.schema";
import { organizationImportController, organizationTemplateController } from "../controllers/import.controller";

const router = Router();

router.get("/", can("drivers", "view"), validate({ query: driverListQuerySchema }), organizationDriverController.list);
router.get("/template", can("drivers", "create"), organizationTemplateController("drivers"));
router.post("/import", can("drivers", "create"), validate({ body: importBodySchema }), organizationImportController("drivers"));
router.get("/:id/wallet", abonehOnly, can("driver_wallets", "view"), organizationAbonehController.driverWallet);
router.post(
  "/:id/wallet",
  abonehOnly,
  can("driver_wallets", "create"),
  validate({ body: addDriverRevenueSchema }),
  idempotent({ required: false }),
  organizationAbonehController.addDriverRevenue
);
router.get("/:id", can("drivers", "view"), organizationDriverController.getById);
router.post("/", can("drivers", "create"), validate({ body: createDriverSchema }), organizationDriverController.create);
router.put("/:id", can("drivers", "update"), validate({ body: updateDriverSchema }), organizationDriverController.update);
router.delete("/:id", can("drivers", "delete"), organizationDriverController.remove);

export default router;
