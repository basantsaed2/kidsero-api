import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createRouteSchema,
  routeListQuerySchema,
  updateRouteSchema,
} from "../../../modules/routes/routes.schema";
import { organizationRouteController } from "../controllers/route.controller";

const router = Router();

router.get("/", can("routes", "view"), validate({ query: routeListQuerySchema }), organizationRouteController.list);
router.get("/:id", can("routes", "view"), organizationRouteController.getById);
router.post("/", can("routes", "create"), validate({ body: createRouteSchema }), organizationRouteController.create);
router.put("/:id", can("routes", "update"), validate({ body: updateRouteSchema }), organizationRouteController.update);
router.delete("/:id", can("routes", "delete"), organizationRouteController.remove);

export default router;
