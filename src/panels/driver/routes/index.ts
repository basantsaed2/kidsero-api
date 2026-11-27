import { Router } from "express";
import { driverAuthController } from "../controllers/auth.controller";
import profileRoutes from "./profile.routes";
import tripsRoutes from "./trips.routes";
import tripRoutes from "./trip.routes";

const router = Router();

router.post("/logout", driverAuthController.logout);
router.use("/profile", profileRoutes);
router.use("/trips", tripsRoutes);
router.use("/trip", tripRoutes);

export default router;
