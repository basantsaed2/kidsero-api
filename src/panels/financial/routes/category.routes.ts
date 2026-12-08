import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { financialController as c } from "../controllers/financial.controller";
import { categoryListQuerySchema, createCategorySchema, updateCategorySchema } from "../../../modules/catalog/catalog.schema";

const router = Router();

router.get("/", validate({ query: categoryListQuerySchema }), c.listCategories);
router.get("/:id", c.getCategory);
router.post("/", validate({ body: createCategorySchema }), c.createCategory);
router.put("/:id", validate({ body: updateCategorySchema }), c.updateCategory);
router.delete("/:id", c.removeCategory);

export default router;
