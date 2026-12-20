import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import express, { NextFunction, Request, Response } from "express";
import parentRoutes from "../../src/panels/parent/routes";

/**
 * Every top-level parent module has its own prefix in routes/index.ts (no router on "/").
 * The URLs the apps call must still reach a handler: without a token the handler answers
 * 401 (or validation 400 first), an unknown path falls through to 404.
 */
describe("Parent route mounts", () => {
  let server: Server;
  let base: string;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/parents", parentRoutes);
    app.use((_req: Request, res: Response) => res.status(404).json({ matched: false }));
    app.use((err: { statusCode?: number }, _req: Request, res: Response, _next: NextFunction) =>
      res.status(err.statusCode ?? 500).json({ matched: true })
    );
    server = app.listen(0);
    await new Promise<void>((r) => server.once("listening", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/parents`;
  });
  after(() => server.close());

  const call = async (method: string, path: string) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
    return res.status;
  };

  for (const [method, path] of [
    ["GET", "/aboneh"],
    ["GET", "/aboneh-subscriptions"],
    ["POST", "/aboneh-subscriptions"],
    ["GET", "/parent-plans"],
    ["GET", "/payment-methods"],
    ["POST", "/subscribe"],
    ["GET", "/subscription"],
  ] as const) {
    it(`${method} ${path} reaches its handler`, async () => {
      assert.notEqual(await call(method, path), 404);
    });
  }

  for (const [method, path] of [
    ["GET", "/aboneh/extra"],
    ["GET", "/subscribe"],
    ["POST", "/subscription"],
    ["POST", "/parent-plans"],
  ] as const) {
    it(`${method} ${path} is not a route`, async () => {
      assert.equal(await call(method, path), 404);
    });
  }
});
