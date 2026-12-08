import { PrismaClient } from "@prisma/client";
import { handleScopedOperation } from "./scoped-operation";

/**
 * Financial app scoping (contract v1.3 Part 8): every query on these models made
 * through `forDepartment(id)` gets `departmentId = id` (where / create data), and
 * a findUnique of another department's row returns null, so a foreign id is a 404.
 *
 * It is a thin proxy over the shared client (looked up on every call), so it
 * also works inside tests that stub the client's models.
 */
const SCOPED = {
  productCategory: "ProductCategory",
  product: "Product",
  purchase: "Purchase",
  departmentTransaction: "DepartmentTransaction",
  payout: "Payout",
} as const;

export const DEPARTMENT_SCOPED_MODELS = new Set<string>(Object.values(SCOPED));

type ScopedKey = keyof typeof SCOPED;
export type DepartmentPrismaClient = Pick<PrismaClient, ScopedKey>;

export function createDepartmentScope(base: PrismaClient, departmentId: string): DepartmentPrismaClient {
  const scoped = {} as Record<string, unknown>;
  for (const [key, model] of Object.entries(SCOPED)) {
    scoped[key] = new Proxy(
      {},
      {
        get(_t, operation: string) {
          return (args: unknown) =>
            handleScopedOperation({
              model,
              operation,
              args,
              models: DEPARTMENT_SCOPED_MODELS,
              field: "departmentId",
              value: departmentId,
              query: (a) =>
                (base as unknown as Record<string, Record<string, (x: unknown) => Promise<unknown>>>)[key]![operation]!(a),
            });
        },
      }
    );
  }
  return scoped as unknown as DepartmentPrismaClient;
}
