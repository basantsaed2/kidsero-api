import { Router } from "express";
import { parentTransferRequestController } from "../controllers/transfer-request.controller";

const router = Router();

// §9.7: accept / reject take no body (any body is ignored).
router.get("/", parentTransferRequestController.listPending);
router.post("/:id/accept", parentTransferRequestController.accept);
router.post("/:id/reject", parentTransferRequestController.reject);

export default router;
