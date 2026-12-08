import { NextFunction, Request, RequestHandler, Response } from "express";

/** Wraps an async controller method so a thrown error reaches the error middleware. */
export function handler(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}
