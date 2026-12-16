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

/** A generated file. fileName must be a plain ASCII name. */
export function sendFile(res: Response, content: Buffer, fileName: string, mimeType: string): void {
  res
    .set({
      "Content-Type": mimeType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      // Lets a browser app on another origin read the file name.
      "Access-Control-Expose-Headers": "Content-Disposition",
      "Cache-Control": "no-store",
    })
    .send(content);
}
