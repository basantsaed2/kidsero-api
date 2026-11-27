import { Router } from "express";
import { organizationProfileController } from "../controllers/profile.controller";

const router = Router();

router.get("/", organizationProfileController.get);

export default router;
