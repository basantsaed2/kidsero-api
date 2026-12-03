import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleTenantOperation } from "../../src/prisma/tenant.extension";

describe("tenantExtension (handleTenantOperation)", () => {
  const tokenOrgId = "org-token-123";

  it("injects organizationId into where for findMany, findFirst, count, updateMany, deleteMany, update, delete", async () => {
    const ops = ["findMany", "findFirst", "count", "updateMany", "deleteMany", "update", "delete"];

    for (const operation of ops) {
      let capturedArgs: Record<string, unknown> | undefined;
      await handleTenantOperation({
        model: "Vehicle",
        operation,
        args: { where: { id: "v1", organizationId: "evil-org" }, data: { busNum: "12", organizationId: "evil-org" } },
        organizationId: tokenOrgId,
        query: async (args) => {
          capturedArgs = args as Record<string, unknown>;
          return [];
        },
      });

      assert.equal((capturedArgs?.where as Record<string, unknown>).organizationId, tokenOrgId);
      if (operation === "update" || operation === "updateMany") {
        assert.equal((capturedArgs?.data as Record<string, unknown>).organizationId, undefined);
      }
    }
  });

  it("injects and overrides organizationId on create and createMany", async () => {
    let capturedCreate: Record<string, unknown> | undefined;
    await handleTenantOperation({
      model: "Student",
      operation: "create",
      args: { data: { name: "Ahmed", organizationId: "evil-org" } },
      organizationId: tokenOrgId,
      query: async (args) => {
        capturedCreate = args as Record<string, unknown>;
        return {};
      },
    });
    assert.equal((capturedCreate?.data as Record<string, unknown>).organizationId, tokenOrgId);

    let capturedCreateMany: Record<string, unknown> | undefined;
    await handleTenantOperation({
      model: "Driver",
      operation: "createMany",
      args: { data: [{ name: "Omar", organizationId: "evil-org" }, { name: "Ali" }] },
      organizationId: tokenOrgId,
      query: async (args) => {
        capturedCreateMany = args as Record<string, unknown>;
        return { count: 2 };
      },
    });
    const rows = capturedCreateMany?.data as Array<Record<string, unknown>>;
    assert.equal(rows[0]?.organizationId, tokenOrgId);
    assert.equal(rows[1]?.organizationId, tokenOrgId);
  });

  it("filters findUnique results belonging to another organization", async () => {
    const foreignResult = await handleTenantOperation({
      model: "Trip",
      operation: "findUnique",
      args: { where: { id: "t1" } },
      organizationId: tokenOrgId,
      query: async () => ({ id: "t1", organizationId: "other-org" }),
    });
    assert.equal(foreignResult, null);

    const ownResult = await handleTenantOperation({
      model: "Trip",
      operation: "findUnique",
      args: { where: { id: "t1" } },
      organizationId: tokenOrgId,
      query: async () => ({ id: "t1", organizationId: tokenOrgId }),
    });
    assert.deepEqual(ownResult, { id: "t1", organizationId: tokenOrgId });
  });

  it("does NOT touch global models (Country, City, Zone, Plan, Settings, Organization)", async () => {
    const globalModels = ["Country", "City", "Zone", "Plan", "Settings", "Organization"];

    for (const model of globalModels) {
      const originalArgs = { where: { id: "1" }, data: { name: "Test" } };
      let capturedArgs: unknown;

      await handleTenantOperation({
        model,
        operation: "findMany",
        args: originalArgs,
        organizationId: tokenOrgId,
        query: async (args) => {
          capturedArgs = args;
          return [];
        },
      });

      assert.deepEqual(capturedArgs, originalArgs);
      assert.equal(
        ((capturedArgs as Record<string, unknown>).where as Record<string, unknown>).organizationId,
        undefined
      );
    }
  });
});
