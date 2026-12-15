import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "../errors/app-error";
import { env } from "../../config/env";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): Response {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      message: err.message,
      errors: err.errors,
      ...(err.data !== undefined ? { data: err.data } : {}),
    });
  }

  if (err instanceof z.ZodError) {
    return res.status(400).json({
      message: "Validation failed",
      errors: err.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join(".") : "body",
        message: issue.message,
      })),
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = Array.isArray(err.meta?.target)
        ? err.meta.target.join(", ")
        : typeof err.meta?.target === "string"
          ? err.meta.target
          : "field";
      return res.status(409).json({
        message: "Resource already exists",
        errors: [{ field: target, message: `${target} already exists` }],
      });
    }

    if (err.code === "P2003" || err.code === "P2014") {
      return res.status(409).json({
        message: "Resource is in use and cannot be modified or deleted",
        errors: [],
      });
    }

    if (err.code === "P2025") {
      return res.status(404).json({
        message: "Resource not found",
        errors: [],
      });
    }
  }

  // body-parser: request body over the route's limit (was a 500 before v1.3).
  if (err && typeof err === "object" && (err as { type?: string }).type === "entity.too.large") {
    return res.status(413).json({
      message: "Request body is too large",
      errors: [],
    });
  }

  if (err instanceof SyntaxError && "status" in err && (err as { status?: number }).status === 400) {
    return res.status(400).json({
      message: "Invalid JSON payload",
      errors: [],
    });
  }

  if (env.NODE_ENV !== "production") {
    console.error("Unhandled error:", err);
  }

  return res.status(500).json({
    message: "Internal server error",
    errors: [],
  });
}
