import { Router } from "express";
import { parentAbonehController as c } from "../controllers/aboneh.controller";

/** Contract v1.7 — mounted at /aboneh. */
const router = Router();

router.get("/", c.listTrips);

export default router;
