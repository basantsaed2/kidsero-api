import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { updateOrganizationAccountSchema } from "../../../modules/org-account/org-account.schema";
import { organizationAccountController } from "../controllers/account.controller";

// Extension (not in contract v2): the logged-in user's own account; no can() needed.
const router = Router();

router.get("/", organizationAccountController.get);
router.put("/", validate({ body: updateOrganizationAccountSchema }), organizationAccountController.update);

export default router;
