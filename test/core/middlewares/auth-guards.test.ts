import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../../src/config/env";
import { prisma } from "../../../src/prisma/client";
import { authenticate } from "../../../src/core/middlewares/auth.middleware";
import { requirePanel } from "../../../src/core/middlewares/panel.middleware";
import { can } from "../../../src/core/middlewares/permissions.middleware";
import { errorHandler } from "../../../src/core/middlewares/error.middleware";

function createMockRes() {
  const res: {
    statusCode: number;
    body: unknown;
    status: (c: number) => unknown;
    json: (b: unknown) => unknown;
  } = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & {
    statusCode: number;
    body: { message: string; errors: unknown[] };
  };
}

async function runChain(
  middlewares: Array<(req: Request, res: Response, next: NextFunction) => unknown>,
  req: Request
) {
  const res = createMockRes();
  let caughtErr: unknown;

  for (const mw of middlewares) {
    let nextCalled = false;
    const next: NextFunction = (err?: unknown) => {
      if (err) {
        caughtErr = err;
        return;
      }
      nextCalled = true;
    };

    await mw(req, res, next);
    if (caughtErr) {
      errorHandler(caughtErr, req, res, () => {});
      return res;
    }
    if (!nextCalled) {
      return res;
    }
  }
  return res;
}

describe("Auth, Panel, and Permission Guards", () => {
  const originalRevoked = prisma.revokedToken;
  const originalOrg = prisma.organization;
  const originalAdmin = prisma.admin;

  afterEach(() => {
    Object.defineProperty(prisma, "revokedToken", { value: originalRevoked, configurable: true });
    Object.defineProperty(prisma, "organization", { value: originalOrg, configurable: true });
    Object.defineProperty(prisma, "admin", { value: originalAdmin, configurable: true });
  });

  it("returns 401 when Authorization token is missing", async () => {
    const req = { headers: {} } as Request;
    const res = await runChain(
      [
        authenticate,
        (_req, r) => {
          r.status(200).json({ message: "success", data: {} });
        },
      ],
      req
    );
    assert.equal(res.statusCode, 401);
    assert.ok(res.body.message);
    assert.ok(Array.isArray(res.body.errors));
  });

  it("returns 401 when token jti is in revoked_tokens", async () => {
    Object.defineProperty(prisma, "revokedToken", {
      value: { findUnique: async () => ({ id: "rev-1" }) },
      configurable: true,
    });

    const token = jwt.sign(
      { sub: "drv-1", panel: "driver", organizationId: "org-1", jti: "revoked-jti" },
      env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = await runChain(
      [
        authenticate,
        requirePanel("driver"),
        (_req, r) => {
          r.status(200).json({ message: "success", data: {} });
        },
      ],
      req
    );
    assert.equal(res.statusCode, 401);
  });

  it("returns 403 when an organization token accesses /api/superadmin/*", async () => {
    Object.defineProperty(prisma, "revokedToken", {
      value: { findUnique: async () => null },
      configurable: true,
    });
    Object.defineProperty(prisma, "organization", {
      value: { findUnique: async () => ({ id: "org-1", status: "active" }) },
      configurable: true,
    });

    const orgToken = jwt.sign(
      { sub: "org-1", panel: "organization", organizationId: "org-1", jti: "jti-org-1" },
      env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const req = { headers: { authorization: `Bearer ${orgToken}` } } as Request;
    const res = await runChain(
      [
        authenticate,
        requirePanel("superadmin"),
        (_req, r) => {
          r.status(200).json({ message: "success", data: {} });
        },
      ],
      req
    );
    assert.equal(res.statusCode, 403);
  });

  it("can() denies with 403 when action is not in permissions list, and allows when present", async () => {
    Object.defineProperty(prisma, "revokedToken", {
      value: { findUnique: async () => null },
      configurable: true,
    });
    Object.defineProperty(prisma, "admin", {
      value: {
        findFirst: async () => ({
          id: "adm-1",
          organizationId: "org-1",
          organization: { status: "active" },
          role: {
            permissions: [{ resource: "vehicles", actions: ["view"] }],
          },
        }),
      },
      configurable: true,
    });

    const adminToken = jwt.sign(
      { sub: "adm-1", panel: "organization", organizationId: "org-1", jti: "jti-adm-1" },
      env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const viewReq = { headers: { authorization: `Bearer ${adminToken}` } } as Request;
    const viewRes = await runChain(
      [
        authenticate,
        requirePanel("organization"),
        can("vehicles", "view"),
        (_req, r) => {
          r.status(200).json({ message: "success", data: {} });
        },
      ],
      viewReq
    );
    assert.equal(viewRes.statusCode, 200);

    const createReq = { headers: { authorization: `Bearer ${adminToken}` } } as Request;
    const createRes = await runChain(
      [
        authenticate,
        requirePanel("organization"),
        can("vehicles", "create"),
        (_req, r) => {
          r.status(200).json({ message: "success", data: {} });
        },
      ],
      createReq
    );
    assert.equal(createRes.statusCode, 403);
  });
});
