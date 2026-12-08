import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { transferListQuerySchema } from "../../../modules/transfers/transfers.schema";
import { organizationStudentTransferController } from "../controllers/student-transfer.controller";

const router = Router();

router.get(
  "/",
  can("student_transfers", "view"),
  validate({ query: transferListQuerySchema }),
  organizationStudentTransferController.list
);
router.delete("/:id", can("student_transfers", "delete"), organizationStudentTransferController.cancel);

export default router;
