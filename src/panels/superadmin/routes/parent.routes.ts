import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { adminParentListQuerySchema } from "../../../modules/parents/parents.schema";
import { superadminParentController } from "../controllers/parent.controller";

const router = Router();

// Contract v1.3 §5.2: read-only list. The super admin does not create parent accounts.
router.get("/", can("parents", "view"), validate({ query: adminParentListQuerySchema }), superadminParentController.list);

export default router;
