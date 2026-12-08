import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { createPaymentSchema } from "../../../modules/payments/payments.schema";
import { parentPaymentController } from "../controllers/payment.controller";

/** Paymob payments (extension, not in contract v1.3). */
const router = Router();

router.post("/", validate({ body: createPaymentSchema }), parentPaymentController.create);
router.get("/:id", parentPaymentController.getById);

export default router;
