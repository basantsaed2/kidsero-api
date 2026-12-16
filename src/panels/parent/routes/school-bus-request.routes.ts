import { Router } from "express";
import { parentAbonehController as c } from "../controllers/aboneh.controller";

const router = Router();

router.get("/", c.listSchoolBusRequests);
router.post("/:id/accept", c.acceptSchoolBusRequest);
router.post("/:id/reject", c.rejectSchoolBusRequest);

export default router;
