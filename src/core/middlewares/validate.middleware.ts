import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { BadRequestError, ValidationErrorItem } from "../errors/app-error";

interface ValidationSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

function formatZodIssues(issues: z.core.$ZodIssue[], fallbackField: string): ValidationErrorItem[] {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : fallbackField,
    message: issue.message,
  }));
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const errors: ValidationErrorItem[] = [];

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues, "params"));
      } else {
        Object.assign(req.params, result.data);
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues, "query"));
      } else {
        req.validatedQuery = result.data as Record<string, unknown>;
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues, "body"));
      } else {
        req.body = result.data;
      }
    }

    if (errors.length > 0) {
      return next(new BadRequestError("Validation failed", errors));
    }

    next();
  };
}
