import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { createProductSchema, productListQuerySchema, updateProductSchema } from "../../../modules/catalog/catalog.schema";

const router = Router();

router.get("/", validate({ query: productListQuerySchema }), c.listProducts);
router.get("/:id", c.getProduct);
router.post("/", validate({ body: createProductSchema }), c.createProduct);
router.put("/:id", validate({ body: updateProductSchema }), c.updateProduct);
router.delete("/:id", c.removeProduct);

export default router;
