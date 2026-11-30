import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  driverHistoryQuerySchema,
  driverPickupPointActionSchema,
  driverTripActionSchema,
} from "../../../modules/drivers/driver-app.schema";
import { driverTripController } from "../controllers/trip.controller";

const router = Router();

router.post("/start", validate({ body: driverTripActionSchema }), driverTripController.start);
router.post("/end", validate({ body: driverTripActionSchema }), driverTripController.end);
router.post(
  "/pickup-point/arrive",
  validate({ body: driverPickupPointActionSchema }),
  driverTripController.arrive
);
router.post(
  "/pickup-point/complete",
  validate({ body: driverPickupPointActionSchema }),
  driverTripController.complete
);
router.get("/history", validate({ query: driverHistoryQuerySchema }), driverTripController.history);

export default router;
