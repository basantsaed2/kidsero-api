/**
 * Generic row scoping used by the tenant (`forTenant`) and department
 * (`forDepartment`) Prisma extensions: every query on a scoped model gets
 * `<field> = <value>` in its where / data, and a `findUnique` of a row that
 * belongs to another scope returns null.
 */
import { Prisma } from "@prisma/client";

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

function stripField(data: unknown, field: string): unknown {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map((item) => stripField(item, field));
  const rest = { ...(data as Record<string, unknown>) };
  delete rest[field];
  return rest;
}

export interface ScopedOperationParams {
  model?: string;
  operation: string;
  args: unknown;
  /** Prisma model names (e.g. "Product") that carry `field`. */
  models: ReadonlySet<string>;
  field: string;
  value: string;
  query: (args: unknown) => Promise<unknown>;
}

export async function handleScopedOperation(params: ScopedOperationParams): Promise<unknown> {
  const { model, operation, args, models, field, value, query } = params;

  if (!model || !models.has(model)) {
    return query(args);
  }

  const mutableArgs = (args ? { ...(args as Record<string, unknown>) } : {}) as Record<string, unknown>;

  if (WHERE_FILTER_OPERATIONS.has(operation)) {
    const currentWhere = (mutableArgs.where as Record<string, unknown> | undefined) ?? {};
    mutableArgs.where = { ...currentWhere, [field]: value };
    if ((operation === "update" || operation === "updateMany") && mutableArgs.data) {
      mutableArgs.data = stripField(mutableArgs.data, field);
    }
    return query(mutableArgs);
  }

  if (operation === "findUnique" || operation === "findUniqueOrThrow") {
    const result = (await query(mutableArgs)) as Record<string, unknown> | null;
    if (result && result[field] !== value) {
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
    mutableArgs.data = { ...currentData, [field]: value };
    return query(mutableArgs);
  }

  if (operation === "createMany" || operation === "createManyAndReturn") {
    const data = mutableArgs.data;
    if (Array.isArray(data)) {
      mutableArgs.data = data.map((item) => ({ ...(item as Record<string, unknown>), [field]: value }));
    } else if (data && typeof data === "object") {
      mutableArgs.data = { ...(data as Record<string, unknown>), [field]: value };
    }
    return query(mutableArgs);
  }

  if (operation === "upsert") {
    const currentWhere = (mutableArgs.where as Record<string, unknown> | undefined) ?? {};
    const currentCreate = (mutableArgs.create as Record<string, unknown> | undefined) ?? {};
    mutableArgs.where = { ...currentWhere, [field]: value };
    mutableArgs.create = { ...currentCreate, [field]: value };
    if (mutableArgs.update) mutableArgs.update = stripField(mutableArgs.update, field);
    return query(mutableArgs);
  }

  return query(mutableArgs);
}
