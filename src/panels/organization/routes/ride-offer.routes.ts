import { Router } from "express";
import { can } from "../../../core/middlewares/permissions.middleware";
import { validate } from "../../../core/middlewares/validate.middleware";
import { createRideOfferReplySchema, rideOfferListQuerySchema } from "../../../modules/ride-offers/ride-offers.schema";
import { organizationAbonehController as c } from "../controllers/aboneh.controller";

const router = Router();

router.get("/", can("ride_offers", "view"), validate({ query: rideOfferListQuerySchema }), c.listRideOffers);
router.post("/:id/replies", can("ride_offers", "create"), validate({ body: createRideOfferReplySchema }), c.replyToRideOffer);

export default router;
