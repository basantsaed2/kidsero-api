import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { Request, Response } from "express";
import { errorHandler } from "../../../src/core/middlewares/error.middleware";

function createMockRes() {
  const res: { statusCode: number; body: unknown; status: (c: number) => unknown; json: (b: unknown) => unknown } = {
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
  return res as unknown as Response & { statusCode: number; body: { message: string; errors: Array<{ field: string; message: string }> } };
}

describe("errorHandler middleware", () => {
  const req = {} as Request;
  const next = () => {};

  it("formats ZodError as 400 with errors[{field, message}]", () => {
    const schema = z.object({ email: z.string().email("Email is invalid") });
    const parsed = schema.safeParse({ email: "bad" });
    assert.equal(parsed.success, false);

    const res = createMockRes();
    errorHandler(parsed.error, req, res, next);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Validation failed");
    assert.equal(res.body.errors[0]?.field, "email");
  });

  it("formats Prisma P2002 as 409", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "7.10.1",
      meta: { target: "email" },
    });
    const res = createMockRes();
    errorHandler(err, req, res, next);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.errors[0]?.field, "email");
  });

  it("formats Prisma P2003 and P2014 as 409", () => {
    for (const code of ["P2003", "P2014"]) {
      const err = new Prisma.PrismaClientKnownRequestError("FK constraint", {
        code,
        clientVersion: "7.10.1",
      });
      const res = createMockRes();
      errorHandler(err, req, res, next);
      assert.equal(res.statusCode, 409);
    }
  });

  it("formats unknown errors as 500 without leaking details", () => {
    const res = createMockRes();
    errorHandler(new Error("secret db password leaked"), req, res, next);
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { message: "Internal server error", errors: [] });
  });
});
