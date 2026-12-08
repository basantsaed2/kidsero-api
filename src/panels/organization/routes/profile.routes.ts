import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { updateOrganizationProfileSchema } from "../../../modules/org-account/org-account.schema";
import { organizationProfileController } from "../controllers/profile.controller";

const router = Router();

router.get("/", organizationProfileController.get);
// Extension (not in contract v2): owner only, checked before validation.
router.put(
  "/",
  organizationProfileController.ownerOnly,
  validate({ body: updateOrganizationProfileSchema }),
  organizationProfileController.update
);

export default router;
