import { Prisma, PrismaClient } from "@prisma/client";
import { handleScopedOperation } from "./scoped-operation";

export const TENANT_SCOPED_MODELS = new Set<string>([
  "Role",
  "Admin",
  "Vehicle",
  "Driver",
  "Student",
  "PickupPoint",
  "Route",
  "Trip",
  "TripRun",
  "Invoice",
  // Contract v1.3 Phase 3
  "FinancialDepartment",
]);

export async function handleTenantOperation(params: {
  model?: string;
  operation: string;
  args: unknown;
  organizationId: string;
  query: (args: unknown) => Promise<unknown>;
}): Promise<unknown> {
  const { organizationId, ...rest } = params;
  return handleScopedOperation({
    ...rest,
    models: TENANT_SCOPED_MODELS,
    field: "organizationId",
    value: organizationId,
  });
}

export function tenantExtension(organizationId: string) {
  return Prisma.defineExtension({
    name: "tenantScope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          return handleTenantOperation({
            model,
            operation,
            args,
            organizationId,
            query: query as (a: unknown) => Promise<unknown>,
          });
        },
      },
    },
  });
}

export function createTenantClient(baseClient: PrismaClient, organizationId: string) {
  return baseClient.$extends(tenantExtension(organizationId));
}

export type TenantPrismaClient = ReturnType<typeof createTenantClient>;
