import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env";
import { BadRequestError } from "../errors/app-error";

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png"]);
const ALLOWED_DOCUMENT_MIMES = new Set(["application/pdf"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

/** §0.6 image types (jpeg, jpg, png). */
export function isAllowedImageMime(mimeType: string): boolean {
  return ALLOWED_IMAGE_MIMES.has(mimeType.toLowerCase().trim());
}

export const fileUploadSchema = z.object({
  fileName: z.string().min(1, "fileName is required"),
  mimeType: z.string().min(1, "mimeType is required"),
  base64: z.string().min(1, "base64 is required"),
});

export type FileUploadInput = z.infer<typeof fileUploadSchema>;

export interface SaveFileOptions {
  allowPdf?: boolean;
}

export interface StorageProvider {
  save(
    folder: string,
    file: FileUploadInput,
    fieldName: string,
    options?: SaveFileOptions
  ): Promise<string>;
  delete(relativePath: string | null | undefined): Promise<void>;
  getPublicUrl(relativePath: string | null | undefined): string | null;
}

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "application/pdf": ".pdf",
};

const BASE64_REGEX = /^[A-Za-z0-9+/]*={0,2}$/;

class LocalStorageProvider implements StorageProvider {
  private readonly rootDir = path.resolve(process.cwd(), "uploads");

  async save(
    folder: string,
    file: FileUploadInput,
    fieldName: string,
    options?: SaveFileOptions
  ): Promise<string> {
    const mime = file.mimeType.toLowerCase().trim();
    const isImage = ALLOWED_IMAGE_MIMES.has(mime);
    const isPdf = Boolean(options?.allowPdf) && ALLOWED_DOCUMENT_MIMES.has(mime);

    if (!isImage && !isPdf) {
      const allowed = options?.allowPdf
        ? "image/jpeg, image/jpg, image/png, application/pdf"
        : "image/jpeg, image/jpg, image/png";
      throw new BadRequestError("Validation failed", [
        { field: fieldName, message: `Invalid mimeType. Allowed: ${allowed}` },
      ]);
    }

    const cleanedBase64 = file.base64.replace(/\s+/g, "");
    if (
      cleanedBase64.length === 0 ||
      cleanedBase64.length % 4 !== 0 ||
      !BASE64_REGEX.test(cleanedBase64)
    ) {
      throw new BadRequestError("Validation failed", [
        { field: fieldName, message: "Invalid base64 encoding" },
      ]);
    }

    // Approximate max base64 length check before allocating buffer
    if (cleanedBase64.length > 7_000_000) {
      throw new BadRequestError("Validation failed", [
        { field: fieldName, message: "File exceeds maximum allowed size of 5 MB" },
      ]);
    }

    const buffer = Buffer.from(cleanedBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_FILE_BYTES) {
      throw new BadRequestError("Validation failed", [
        { field: fieldName, message: "File exceeds maximum allowed size of 5 MB" },
      ]);
    }

    const safeBaseName = path
      .basename(file.fileName, path.extname(file.fileName))
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 50);
    const ext = MIME_TO_EXT[mime] ?? ".bin";
    const uniqueName = `${crypto.randomUUID()}-${safeBaseName || "file"}${ext}`;

    const targetDir = path.join(this.rootDir, folder);
    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(path.join(targetDir, uniqueName), buffer);

    return `${folder}/${uniqueName}`;
  }

  async delete(relativePath: string | null | undefined): Promise<void> {
    if (!relativePath) return;
    const normalized = relativePath.replace(/^\/+/, "");
    const fullPath = path.resolve(this.rootDir, normalized);
    if (!fullPath.startsWith(this.rootDir)) return;

    try {
      await fs.unlink(fullPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        throw err;
      }
    }
  }

  getPublicUrl(relativePath: string | null | undefined): string | null {
    if (!relativePath) return null;
    const normalized = relativePath.replace(/^\/+/, "");
    return `${env.BASE_URL}/uploads/${normalized}`;
  }
}

export const fileStorage: StorageProvider = new LocalStorageProvider();

export async function replaceFileOnUpdate(
  folder: string,
  incoming: FileUploadInput | null | undefined,
  currentPath: string | null | undefined,
  fieldName: string,
  options?: SaveFileOptions
): Promise<string | null> {
  if (incoming === undefined || incoming === null) {
    return currentPath ?? null;
  }
  const newPath = await fileStorage.save(folder, incoming, fieldName, options);
  if (currentPath) {
    await fileStorage.delete(currentPath);
  }
  return newPath;
}
