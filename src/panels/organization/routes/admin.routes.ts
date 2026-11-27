import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  adminListQuerySchema,
  createAdminSchema,
  updateAdminSchema,
} from "../../../modules/admins/admins.schema";
import { organizationAdminController } from "../controllers/admin.controller";

const router = Router();

router.get("/", can("admins", "view"), validate({ query: adminListQuerySchema }), organizationAdminController.list);
router.get("/:id", can("admins", "view"), organizationAdminController.getById);
router.post("/", can("admins", "create"), validate({ body: createAdminSchema }), organizationAdminController.create);
router.put("/:id", can("admins", "update"), validate({ body: updateAdminSchema }), organizationAdminController.update);
router.delete("/:id", can("admins", "delete"), organizationAdminController.remove);

export default router;
