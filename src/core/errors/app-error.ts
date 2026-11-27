export interface ValidationErrorItem {
  field: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly errors: ValidationErrorItem[];
  public readonly isOperational: boolean;

  constructor(statusCode: number, message: string, errors: ValidationErrorItem[] = []) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Bad request", errors: ValidationErrorItem[] = []) {
    super(400, message, errors);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized", errors: ValidationErrorItem[] = []) {
    super(401, message, errors);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", errors: ValidationErrorItem[] = []) {
    super(403, message, errors);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found", errors: ValidationErrorItem[] = []) {
    super(404, message, errors);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict", errors: ValidationErrorItem[] = []) {
    super(409, message, errors);
  }
}
