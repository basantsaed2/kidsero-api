import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { SUPERADMIN_PERMISSIONS, ORGANIZATION_PERMISSIONS } from "../../../src/config/constants";
import { BadRequestError, ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { rolesService } from "../../../src/modules/roles/roles.service";
import { rolesRepository } from "../../../src/modules/roles/roles.repository";
import { adminsService } from "../../../src/modules/admins/admins.service";
import { adminsRepository } from "../../../src/modules/admins/admins.repository";

describe("Phase 4: Roles & Admins scope isolation", () => {
  const origRolesFindById = rolesRepository.findById;
  const origRolesCountAdmins = rolesRepository.countAssignedAdmins;
  const origAdminsFindById = adminsRepository.findById;
  const origAdminsEmailConflict = adminsRepository.findEmailConflict;
  const origAdminsFindRole = adminsRepository.findRoleInScope;
  const origAdminsUpdate = adminsRepository.update;
  const origAdminsCountByScope = adminsRepository.countByScope;

  afterEach(() => {
    rolesRepository.findById = origRolesFindById;
    rolesRepository.countAssignedAdmins = origRolesCountAdmins;
    adminsRepository.findById = origAdminsFindById;
    adminsRepository.findEmailConflict = origAdminsEmailConflict;
    adminsRepository.findRoleInScope = origAdminsFindRole;
    adminsRepository.update = origAdminsUpdate;
    adminsRepository.countByScope = origAdminsCountByScope;
  });

  it("returns separate permission lists for organization scope vs superadmin scope", () => {
    const saPerms = rolesService.getAssignablePermissions(null);
    const orgPerms = rolesService.getAssignablePermissions("org-1");

    assert.equal(saPerms.length, SUPERADMIN_PERMISSIONS.length);
    assert.equal(orgPerms.length, ORGANIZATION_PERMISSIONS.length);
    assert.ok(saPerms.some((p) => p.name === "organizations"));
    assert.ok(!orgPerms.some((p) => p.name === "organizations"));
    assert.ok(orgPerms.some((p) => p.name === "vehicles"));
    assert.ok(!saPerms.some((p) => p.name === "vehicles"));
  });

  it("rejects superadmin-only permissions when creating an organization role (400)", async () => {
    await assert.rejects(
      () =>
        rolesService.create("org-1", {
          name: "Bad Org Role",
          permissions: [{ name: "organizations", actions: ["view"] }],
        }),
      (err: unknown) => err instanceof BadRequestError && err.statusCode === 400
    );
  });

  it("returns 409 when deleting a role assigned to admins", async () => {
    rolesRepository.findById = (async () => ({
      id: "r1",
      organizationId: null,
      name: "Support",
      nameAr: "الدعم",
      permissions: [],
    })) as unknown as typeof rolesRepository.findById;
    rolesRepository.countAssignedAdmins = (async () => 2) as unknown as typeof rolesRepository.countAssignedAdmins;

    await assert.rejects(
      () => rolesService.remove(null, "r1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("isolates roles by scope (org cannot access superadmin role)", async () => {
    rolesRepository.findById = (async (orgId: string | null, id: string) => {
      if (orgId === null && id === "sa-role-1") {
        return { id: "sa-role-1", organizationId: null, name: "SA", nameAr: "SA", permissions: [] };
      }
      return null;
    }) as unknown as typeof rolesRepository.findById;

    const saRole = await rolesService.getById(null, "sa-role-1");
    assert.equal(saRole.id, "sa-role-1");

    await assert.rejects(
      () => rolesService.getById("org-1", "sa-role-1"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
  });

  it("rejects duplicate email across admins and organizations with 409", async () => {
    adminsRepository.findEmailConflict = async () => true;

    await assert.rejects(
      () =>
        adminsService.create("org-1", {
          name: "Ali",
          email: "existing@school.com",
          password: "password123",
          roleId: "r1",
        }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("hashes password on admin PUT only if password is provided", async () => {
    adminsRepository.findById = (async () => ({
      id: "a1",
      name: "Ali",
      email: "ali@x.com",
      roleId: "r1",
      role: { id: "r1", name: "Support", nameAr: "الدعم" },
    })) as unknown as typeof adminsRepository.findById;

    let capturedUpdateWithoutPwd: Record<string, unknown> | undefined;
    adminsRepository.update = (async (_orgId: string | null, _id: string, data: Record<string, unknown>) => {
      capturedUpdateWithoutPwd = data;
      return {
        id: "a1",
        name: "Ali Updated",
        email: "ali@x.com",
        roleId: "r1",
        role: { name: "Support", nameAr: "الدعم" },
      };
    }) as unknown as typeof adminsRepository.update;

    await adminsService.update("org-1", "a1", { name: "Ali Updated" });
    assert.equal(capturedUpdateWithoutPwd?.password, undefined);

    let capturedUpdateWithPwd: Record<string, unknown> | undefined;
    adminsRepository.update = (async (_orgId: string | null, _id: string, data: Record<string, unknown>) => {
      capturedUpdateWithPwd = data;
      return {
        id: "a1",
        name: "Ali Updated",
        email: "ali@x.com",
        roleId: "r1",
        role: { name: "Support", nameAr: "الدعم" },
      };
    }) as unknown as typeof adminsRepository.update;

    await adminsService.update("org-1", "a1", { password: "newpassword" });
    assert.ok(typeof capturedUpdateWithPwd?.password === "string");
    assert.notEqual(capturedUpdateWithPwd?.password, "newpassword");
  });

  it("prevents editing or deleting the seeded Super Admin role (403)", async () => {
    rolesRepository.findById = (async () => ({
      id: "sa-role",
      organizationId: null,
      name: "Super Admin",
      nameAr: "مدير النظام",
      permissions: [],
    })) as unknown as typeof rolesRepository.findById;

    await assert.rejects(
      () => rolesService.update(null, "sa-role", { name: "Hacked" }),
      (err: unknown) => (err as { statusCode?: number }).statusCode === 403
    );

    await assert.rejects(
      () => rolesService.remove(null, "sa-role"),
      (err: unknown) => (err as { statusCode?: number }).statusCode === 403
    );
  });

  it("prevents admin from deleting own account or last super admin (409)", async () => {
    await assert.rejects(
      () => adminsService.remove(null, "a1", "a1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );

    adminsRepository.findById = (async () => ({
      id: "a1",
      name: "Root",
      email: "root@kidsero.com",
      roleId: "sa-role",
      role: { id: "sa-role", name: "Super Admin", nameAr: "مدير النظام" },
    })) as unknown as typeof adminsRepository.findById;
    adminsRepository.countByScope = (async () => 1) as unknown as typeof adminsRepository.countByScope;

    await assert.rejects(
      () => adminsService.remove(null, "a1", "other-admin"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });
});
