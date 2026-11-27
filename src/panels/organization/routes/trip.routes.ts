import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createTripSchema,
  tripListQuerySchema,
  updateTripSchema,
} from "../../../modules/trips/trips.schema";
import { organizationTripController } from "../controllers/trip.controller";

const router = Router();

router.get("/", can("trips", "view"), validate({ query: tripListQuerySchema }), organizationTripController.list);
router.get("/:id", can("trips", "view"), organizationTripController.getById);
router.post("/", can("trips", "create"), validate({ body: createTripSchema }), organizationTripController.create);
router.put("/:id", can("trips", "update"), validate({ body: updateTripSchema }), organizationTripController.update);
router.delete("/:id", can("trips", "delete"), organizationTripController.remove);

export default router;
