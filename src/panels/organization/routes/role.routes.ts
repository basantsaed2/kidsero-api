import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createRoleBodySchema,
  roleListQuerySchema,
  updateRoleBodySchema,
} from "../../../modules/roles/roles.schema";
import { organizationRoleController } from "../controllers/role.controller";

const router = Router();

router.get("/permissions", can("roles", "view"), organizationRoleController.permissions);
router.get("/", can("roles", "view"), validate({ query: roleListQuerySchema }), organizationRoleController.list);
router.get("/:id", can("roles", "view"), organizationRoleController.getById);
router.post("/", can("roles", "create"), validate({ body: createRoleBodySchema(false) }), organizationRoleController.create);
router.put("/:id", can("roles", "update"), validate({ body: updateRoleBodySchema }), organizationRoleController.update);
router.delete("/:id", can("roles", "delete"), organizationRoleController.remove);

export default router;
