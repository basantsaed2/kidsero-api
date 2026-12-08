import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  driverArriveSchema,
  driverArrivedHomeSchema,
  driverBoardingSchema,
  driverCompleteSchema,
  driverEndTripSchema,
  driverHistoryQuerySchema,
  driverStartTripSchema,
} from "../../../modules/drivers/driver-app.schema";
import { driverTripController } from "../controllers/trip.controller";

const router = Router();

router.post("/start", validate({ body: driverStartTripSchema }), driverTripController.start);
router.post("/end", validate({ body: driverEndTripSchema }), driverTripController.end);
router.post("/pickup-point/arrive", validate({ body: driverArriveSchema }), driverTripController.arrive);
router.post(
  "/pickup-point/boarding",
  validate({ body: driverBoardingSchema }),
  driverTripController.boarding
);
router.post(
  "/pickup-point/complete",
  validate({ body: driverCompleteSchema }),
  driverTripController.complete
);
router.post(
  "/students/arrived-home",
  validate({ body: driverArrivedHomeSchema }),
  driverTripController.arrivedHome
);
router.get("/history", validate({ query: driverHistoryQuerySchema }), driverTripController.history);

export default router;
