import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { parentNotificationsQuerySchema } from "../../../modules/parents/parents.schema";
import { parentNotificationController } from "../controllers/notification.controller";

const router = Router();

router.get("/", validate({ query: parentNotificationsQuerySchema }), parentNotificationController.list);

export default router;
