import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import {
  abonehListQuerySchema,
  createAbonehSchema,
  updateAbonehSchema,
} from "../../../modules/aboneh/aboneh-organizations.schema";
import { superadminAbonehController as c } from "../controllers/aboneh.controller";

const router = Router();

router.get("/", can("aboneh", "view"), validate({ query: abonehListQuerySchema }), c.list);
router.get("/:id", can("aboneh", "view"), c.getById);
router.post("/", can("aboneh", "create"), validate({ body: createAbonehSchema }), c.create);
router.put("/:id", can("aboneh", "update"), validate({ body: updateAbonehSchema }), c.update);
router.delete("/:id", can("aboneh", "delete"), c.remove);

export default router;
