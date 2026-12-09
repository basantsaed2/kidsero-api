import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  createPaymentMethodSchema,
  paymentMethodListQuerySchema,
  updatePaymentMethodSchema,
} from "../../../modules/payment-methods/payment-methods.schema";
import { superadminPaymentMethodController as c } from "../controllers/payment-method.controller";

/** Contract v1.4 §11.4. */
const router = Router();

router.get("/", can("payment_methods", "view"), validate({ query: paymentMethodListQuerySchema }), c.list);
router.get("/:id", can("payment_methods", "view"), c.getById);
router.post("/", can("payment_methods", "create"), validate({ body: createPaymentMethodSchema }), c.create);
router.put("/:id", can("payment_methods", "update"), validate({ body: updatePaymentMethodSchema }), c.update);
router.delete("/:id", can("payment_methods", "delete"), c.remove);

export default router;
