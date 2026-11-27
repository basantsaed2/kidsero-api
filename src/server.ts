import "dotenv/config";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./prisma/client";
import { authRepository } from "./modules/auth/auth.repository";

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

function runRevokedTokenCleanup() {
  authRepository.cleanupExpiredRevokedTokens().catch((err) => {
    console.error("Failed to clean up expired revoked tokens:", err);
  });
}

const server = app.listen(env.PORT, () => {
  console.log(`Server running on port ${env.PORT} (${env.NODE_ENV})`);
  runRevokedTokenCleanup();
});

const cleanupInterval = setInterval(runRevokedTokenCleanup, CLEANUP_INTERVAL_MS);
cleanupInterval.unref();

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down gracefully...`);

  clearInterval(cleanupInterval);

  const forceTimer = setTimeout(() => {
    console.error("Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async () => {
    try {
      await prisma.$disconnect();
      process.exit(0);
    } catch (err) {
      console.error("Error disconnecting Prisma:", err);
      process.exit(1);
    }
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
