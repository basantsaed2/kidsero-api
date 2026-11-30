import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  driverTripsQuerySchema,
  tripAlertsQuerySchema,
} from "../../../modules/drivers/driver-app.schema";
import { driverTripController } from "../controllers/trip.controller";

const router = Router();

router.get("/", validate({ query: driverTripsQuerySchema }), driverTripController.list);
router.get("/:id", driverTripController.getById);
router.get("/:id/track", driverTripController.track);
router.get("/:id/alerts", validate({ query: tripAlertsQuerySchema }), driverTripController.alerts);

export default router;
