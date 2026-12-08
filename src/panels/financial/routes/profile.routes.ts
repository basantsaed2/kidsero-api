import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { financialProfileUpdateSchema } from "../../../modules/financial-app/financial-app.schema";

const router = Router();

router.get("/", c.getProfile);
router.put("/", validate({ body: financialProfileUpdateSchema }), c.updateProfile);

export default router;
