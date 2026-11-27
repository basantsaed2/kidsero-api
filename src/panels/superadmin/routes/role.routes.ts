import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createRoleBodySchema,
  roleListQuerySchema,
  updateRoleBodySchema,
} from "../../../modules/roles/roles.schema";
import { superadminRoleController } from "../controllers/role.controller";

const router = Router();

router.get("/permissions", can("roles", "view"), superadminRoleController.permissions);
router.get("/", can("roles", "view"), validate({ query: roleListQuerySchema }), superadminRoleController.list);
router.get("/:id", can("roles", "view"), superadminRoleController.getById);
router.post("/", can("roles", "create"), validate({ body: createRoleBodySchema(true) }), superadminRoleController.create);
router.put("/:id", can("roles", "update"), validate({ body: updateRoleBodySchema }), superadminRoleController.update);
router.delete("/:id", can("roles", "delete"), superadminRoleController.remove);

export default router;
