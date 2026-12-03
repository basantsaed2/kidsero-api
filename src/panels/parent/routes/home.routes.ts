import { Router } from "express";
import { parentHomeController } from "../controllers/home.controller";

const router = Router();

router.get("/", parentHomeController.get);

export default router;
