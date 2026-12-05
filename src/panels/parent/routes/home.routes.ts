import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { parentHomeQuerySchema } from "../../../modules/parents/parents.schema";
import { parentHomeController } from "../controllers/home.controller";

const router = Router();

router.get("/", validate({ query: parentHomeQuerySchema }), parentHomeController.get);

export default router;
