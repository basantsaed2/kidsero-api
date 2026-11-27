import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(8, "JWT_SECRET must be at least 8 characters"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  BASE_URL: z.string().url("BASE_URL must be a valid URL").default("http://localhost:3000"),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  CORS_ORIGINS: z.string().optional().default(""),
  TRUST_PROXY: z.string().optional().default(""),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const corsOrigins = parsed.data.CORS_ORIGINS.split(",")
  .map((o) => o.trim())
  .filter((o) => o.length > 0);

if (parsed.data.NODE_ENV === "production") {
  if (
    parsed.data.JWT_SECRET.length < 32 ||
    parsed.data.JWT_SECRET.toLowerCase().includes("change-me")
  ) {
    console.error(
      "Invalid JWT_SECRET in production: must be at least 32 characters and not a placeholder."
    );
    process.exit(1);
  }

  if (corsOrigins.length === 0) {
    console.error("CORS_ORIGINS is required in production.");
    process.exit(1);
  }
}

export const env = {
  ...parsed.data,
  BASE_URL: parsed.data.BASE_URL.replace(/\/+$/, ""),
  corsOrigins,
};
