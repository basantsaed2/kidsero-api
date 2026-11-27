import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { env } from "../config/env";
import { createTenantClient, TenantPrismaClient } from "./tenant.extension";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createBasePrismaClient(): PrismaClient {
  const adapter = new PrismaMariaDb(env.DATABASE_URL);
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createBasePrismaClient();

if (env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export function forTenant(organizationId: string): TenantPrismaClient {
  return createTenantClient(prisma, organizationId);
}
