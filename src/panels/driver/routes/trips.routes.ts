import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { driverTripsQuerySchema } from "../../../modules/drivers/driver-app.schema";
import { driverTripController } from "../controllers/trip.controller";

const router = Router();

router.get("/", validate({ query: driverTripsQuerySchema }), driverTripController.list);
router.get("/:id", driverTripController.getById);

export default router;
