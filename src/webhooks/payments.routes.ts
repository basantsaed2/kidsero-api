import express, { NextFunction, Request, Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { handlePaymobProcessedCallback } from "../modules/payments/paymob-callback.service";

/**
 * Public payment-provider callbacks (extension, not in contract v1.3).
 * Mounted at /api/payments OUTSIDE the panels: no auth (Paymob signs the body
 * with HMAC), a small body limit, and its own rate limit instead of the login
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

router.post(
  "/paymob/processed",
  callbackLimiter,
  express.json({ limit: "64kb" }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await handlePaymobProcessedCallback({ hmac: req.query.hmac, body: req.body });
      if (result.status >= 400) {
        res.status(result.status).json({ message: result.message, errors: [] });
        return;
      }
      res.status(result.status).json({ message: result.message, data: result.data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
