import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { updateParentProfileSchema } from "../../../modules/parents/parents.schema";
import { parentProfileController } from "../controllers/profile.controller";

const router = Router();

router.get("/", parentProfileController.get);
router.put("/", validate({ body: updateParentProfileSchema }), parentProfileController.update);

export default router;
