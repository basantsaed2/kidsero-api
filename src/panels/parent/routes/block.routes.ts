import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { requireProPlan } from "../../../core/middlewares/pro-plan.middleware";
import { parentFinanceController as c } from "../controllers/finance.controller";
import { blockListQuerySchema, createBlockSchema } from "../../../modules/purchase-blocks/purchase-blocks.schema";

/** Contract v1.3 §9.4 (financial access required). */
const router = Router();

router.use(requireProPlan("financial"));
router.get("/", validate({ query: blockListQuerySchema }), c.listBlocks);
router.post("/", validate({ body: createBlockSchema }), c.createBlock);
router.delete("/:id", c.removeBlock);

export default router;
