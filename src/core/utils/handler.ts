import { NextFunction, Request, RequestHandler, Response } from "express";

/**
 * Wraps an async controller method so a thrown error reaches the error middleware.
 * The returned promise settles after the method (or `next(err)`), so tests can await a direct call.
 */
export function handler(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): Promise<void> =>
    fn(req, res).then(
      () => undefined,
      (err: unknown) => next(err)
    );
}
