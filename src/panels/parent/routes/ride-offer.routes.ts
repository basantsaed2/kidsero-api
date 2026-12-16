import { Router } from "express";
import { validate } from "../../../core/middlewares/validate.middleware";
import { createRideOfferSchema, parentRideOfferListQuerySchema } from "../../../modules/ride-offers/ride-offers.schema";
import { parentAbonehController as c } from "../controllers/aboneh.controller";

const router = Router();

router.get("/", validate({ query: parentRideOfferListQuerySchema }), c.listRideOffers);
router.post("/", validate({ body: createRideOfferSchema }), c.createRideOffer);
router.get("/:id", c.getRideOffer);
router.post("/:id/replies/:replyId/accept", c.acceptReply);
router.post("/:id/replies/:replyId/reject", c.rejectReply);

export default router;
