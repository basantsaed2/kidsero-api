import { Prisma, PrismaClient } from "@prisma/client";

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
]);

const WHERE_FILTER_OPERATIONS = new Set<string>([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
]);

function stripOrganizationId(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) {
    return data.map((item) => stripOrganizationId(item));
  }
  const rest = { ...(data as Record<string, unknown>) };
  delete rest.organizationId;
  return rest;
}

export async function handleTenantOperation(params: {
  model?: string;
  operation: string;
  args: unknown;
  organizationId: string;
  query: (args: unknown) => Promise<unknown>;
}): Promise<unknown> {
  const { model, operation, args, organizationId, query } = params;

  if (!model || !TENANT_SCOPED_MODELS.has(model)) {
    return query(args);
  }

  const mutableArgs = (args ? { ...(args as Record<string, unknown>) } : {}) as Record<
    string,
    unknown
  >;

  if (WHERE_FILTER_OPERATIONS.has(operation)) {
    const currentWhere = (mutableArgs.where as Record<string, unknown> | undefined) ?? {};
    mutableArgs.where = { ...currentWhere, organizationId };

    if ((operation === "update" || operation === "updateMany") && mutableArgs.data) {
      mutableArgs.data = stripOrganizationId(mutableArgs.data);
    }

    return query(mutableArgs);
  }

  if (operation === "findUnique" || operation === "findUniqueOrThrow") {
    const result = (await query(mutableArgs)) as { organizationId?: string | null } | null;
    if (result && result.organizationId !== organizationId) {
      if (operation === "findUniqueOrThrow") {
        throw new Prisma.PrismaClientKnownRequestError("Record not found", {
          code: "P2025",
          clientVersion: Prisma.prismaVersion.client,
        });
      }
      return null;
    }
    return result;
  }

  if (operation === "create") {
    const currentData = (mutableArgs.data as Record<string, unknown> | undefined) ?? {};
    mutableArgs.data = { ...currentData, organizationId };
    return query(mutableArgs);
  }

  if (operation === "createMany") {
    const data = mutableArgs.data;
    if (Array.isArray(data)) {
      mutableArgs.data = data.map((item) => ({
        ...(item as Record<string, unknown>),
        organizationId,
      }));
    } else if (data && typeof data === "object") {
      mutableArgs.data = { ...(data as Record<string, unknown>), organizationId };
    }
    return query(mutableArgs);
  }

  if (operation === "upsert") {
    const currentWhere = (mutableArgs.where as Record<string, unknown> | undefined) ?? {};
    const currentCreate = (mutableArgs.create as Record<string, unknown> | undefined) ?? {};
    mutableArgs.where = { ...currentWhere, organizationId };
    mutableArgs.create = { ...currentCreate, organizationId };
    if (mutableArgs.update) {
      mutableArgs.update = stripOrganizationId(mutableArgs.update);
    }
    return query(mutableArgs);
  }

  return query(mutableArgs);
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
