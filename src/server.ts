import "dotenv/config";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./prisma/client";
import { authRepository } from "./modules/auth/auth.repository";
import {
  cleanupOldPushDeliveries,
  initPushDispatcher,
  PushDispatcher,
} from "./services/notifications/push-dispatcher";

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

function runDailyCleanup() {
  authRepository.cleanupExpiredRevokedTokens().catch((err) => {
    console.error("Failed to clean up expired revoked tokens:", err);
  });
  cleanupOldPushDeliveries().catch(() => {
    console.error("Failed to clean up old push deliveries");
  });
}

const server = app.listen(env.PORT, () => {
  console.log(`Server running on port ${env.PORT} (${env.NODE_ENV})`);
  runDailyCleanup();
});

const cleanupInterval = setInterval(runDailyCleanup, CLEANUP_INTERVAL_MS);
cleanupInterval.unref();

// Parent push (FCM). Never blocks or fails the server start.
let pushDispatcher: PushDispatcher | null = null;
initPushDispatcher()
  .then((dispatcher) => {
    pushDispatcher = dispatcher;
    dispatcher.start(env.PUSH_WORKER_INTERVAL_MS);
    dispatcher.kick();
  })
  .catch(() => {
    console.warn("[push] push dispatcher could not start; notifications are still stored.");
  });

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
      // Stop the push worker and wait for the in-flight batch.
      if (pushDispatcher) await pushDispatcher.stop();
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
