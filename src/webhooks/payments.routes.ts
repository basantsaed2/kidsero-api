import express, { NextFunction, Request, Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { handlePaymentCallback } from "../modules/payments/paymob-callback.service";

/**
 * Public payment-gateway callback (contract v1.4 §11.5).
 * Mounted at /api/payments OUTSIDE the panels: no auth (the gateway signs the
 * body; the HMAC of the payment's own method is checked), a small body limit, and its own rate limit instead of the login
 * limiter or the general /api limiter.
 */
const router = Router();

const callbackLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later", errors: [] },
});

/** One handler for the v1.4 path and the older alias (kept for now). */
const callbackHandler = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await handlePaymentCallback({ hmac: req.query.hmac, body: req.body });
    if (result.status >= 400) {
      res.status(result.status).json({ message: result.message, errors: [] });
      return;
    }
    res.status(result.status).json({ message: result.message, data: result.data });
  } catch (err) {
    next(err);
  }
};

// Contract v1.4 §11.5: the callbackUrl saved on an integration method points here.
router.post("/callback", callbackLimiter, express.json({ limit: "64kb" }), callbackHandler);
// Older path (Phase 1), same handler.
router.post("/paymob/processed", callbackLimiter, express.json({ limit: "64kb" }), callbackHandler);

export default router;
