import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { addChildrenSchema } from "../../../modules/parents/parents.schema";
import { parentChildrenController } from "../controllers/children.controller";

const router = Router();

router.get("/", parentChildrenController.list);
router.post("/", validate({ body: addChildrenSchema }), parentChildrenController.add);
router.delete("/:studentId", parentChildrenController.remove);

export default router;
