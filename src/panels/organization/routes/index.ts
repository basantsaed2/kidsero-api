import { Router } from "express";
import roleRoutes from "./role.routes";
import adminRoutes from "./admin.routes";
import vehicleTypeRoutes from "./vehicle-type.routes";
import vehicleRoutes from "./vehicle.routes";
import driverRoutes from "./driver.routes";
import coordinatorRoutes from "./coordinator.routes";
import studentRoutes from "./student.routes";
import zoneRoutes from "./zone.routes";
import profileRoutes from "./profile.routes";
import accountRoutes from "./account.routes";
import pickupPointRoutes from "./pickup-point.routes";
import routeRoutes from "./route.routes";
import tripRoutes from "./trip.routes";
import dashboardRoutes from "./dashboard.routes";
import invoiceRoutes from "./invoice.routes";
import studentTransferRoutes from "./student-transfer.routes";
import financialDepartmentRoutes from "./financial-department.routes";

const router = Router();

router.use("/dashboard", dashboardRoutes);
router.use("/invoice", invoiceRoutes);

router.use("/role", roleRoutes);
router.use("/admin", adminRoutes);
router.use("/vehicles", vehicleTypeRoutes); // /vehicles/types MUST come before /vehicles/:id
router.use("/vehicles", vehicleRoutes);
router.use("/drivers", driverRoutes);
router.use("/coordinators", coordinatorRoutes);
router.use("/students", studentRoutes);
router.use("/student-transfers", studentTransferRoutes);
router.use("/pickup-points", pickupPointRoutes);
router.use("/route", routeRoutes);
router.use("/trips", tripRoutes);
router.use("/zones", zoneRoutes);
router.use("/profile", profileRoutes);
router.use("/account", accountRoutes);
router.use("/financial-departments", financialDepartmentRoutes);

export default router;
