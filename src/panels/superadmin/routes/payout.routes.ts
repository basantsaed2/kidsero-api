import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { adminPayoutListQuerySchema, rejectPayoutSchema } from "../../../modules/payouts/payouts.schema";
import { superadminPayoutController as c } from "../controllers/payout.controller";

const router = Router();

router.get("/", can("payouts", "view"), validate({ query: adminPayoutListQuerySchema }), c.list);
router.post("/:id/approve", can("payouts", "update"), c.approve);
router.post("/:id/reject", can("payouts", "update"), validate({ body: rejectPayoutSchema }), c.reject);

export default router;
