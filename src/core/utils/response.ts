import { Response } from "express";

export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response {
  return res.status(statusCode).json({
    message: "success",
    data,
  });
}

export function sendCreated<T>(res: Response, data: T): Response {
  return sendSuccess(res, data, 201);
}

export function sendDeleted(res: Response): Response {
  return sendSuccess(res, {}, 200);
}
