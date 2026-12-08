import type { IncomingMessage } from "node:http";
import type { Express } from "express";

/**
 * The client IP of a Socket.IO handshake with EXACTLY the Express rule
 * (`req.ip` with the app's "trust proxy" setting from TRUST_PROXY), so the
 * handshake rate limit and the HTTP rate limits see the same address.
 */
export function expressClientIp(app: Express): (req: IncomingMessage) => string {
  return (req) => {
    const view = Object.create(app.request, {
      app: { value: app },
      headers: { value: req.headers },
      socket: { value: req.socket },
      connection: { value: req.socket },
    }) as { ip?: string };
    return view.ip ?? req.socket.remoteAddress ?? "unknown";
  };
}
