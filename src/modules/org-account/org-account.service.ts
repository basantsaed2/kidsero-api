import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { organizationsService } from "../organizations/organizations.service";
import { orgAccountRepository } from "./org-account.repository";
import { UpdateOrganizationAccountInput, UpdateOrganizationProfileInput } from "./org-account.schema";

/**
 * Organization panel self-service (extension, not in contract v2; see
 * docs/CONTRACT_EXTENSIONS.md §6). The caller is identified only by the token:
 * the owner token has sub === organizationId, a sub-admin token has its admin id.
 * A password change keeps the current token valid (provisional).
 */

export interface OrgCaller {
  id: string;
  organizationId: string;
}

export const OWNER_ONLY_MESSAGE = "Only the organization owner can edit the profile";
export const WRONG_CURRENT_PASSWORD_MESSAGE = "Current password is incorrect";

export const isOrganizationOwner = (caller: OrgCaller) => caller.id === caller.organizationId;

const emailConflict = () => new ConflictError("Email already exists", [{ field: "email", message: "Email already exists" }]);

/** Generic message: it never says whether the account or the password was wrong. */
async function checkCurrentPassword(currentPassword: string | undefined, hash: string): Promise<void> {
  const ok = currentPassword !== undefined && (await bcrypt.compare(currentPassword, hash));
  if (!ok) {
    throw new BadRequestError(WRONG_CURRENT_PASSWORD_MESSAGE, [
      { field: "currentPassword", message: WRONG_CURRENT_PASSWORD_MESSAGE },
    ]);
  }
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

function formatAccount(
  row: { id: string; name: string; email: string; roleId?: string; role?: { name: string; nameAr: string | null } },
  isOwner: boolean
) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isOwner,
    roleId: row.roleId ?? null,
    roleName: row.role?.name ?? null,
    roleNameAr: row.role?.nameAr ?? null,
  };
}

export const orgAccountService = {
  /** PUT /api/organization/profile: owner only; returns the GET /profile shape. */
  async updateProfile(caller: OrgCaller, input: UpdateOrganizationProfileInput) {
    if (!isOrganizationOwner(caller)) throw new ForbiddenError(OWNER_ONLY_MESSAGE);
    const existing = await orgAccountRepository.findOwner(caller.organizationId);
    if (!existing) throw new NotFoundError("Organization not found");
    if (input.password !== undefined) await checkCurrentPassword(input.currentPassword, existing.password);

    const data: Prisma.OrganizationUncheckedUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.nameAr !== undefined) data.nameAr = input.nameAr;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.address !== undefined) data.address = input.address;
    if (input.addressAr !== undefined) data.addressAr = input.addressAr;
    if (input.password !== undefined) data.password = await bcrypt.hash(input.password, 10);

    // §0.6: omitted or null keeps the logo; a FileUpload replaces it. The old
    // file is deleted only after the row is saved; a failed save removes the new one.
    const newLogo = input.logo ? await fileStorage.save("organizations", input.logo, "logo") : null;
    if (newLogo) data.logo = newLogo;

    if (Object.keys(data).length > 0) {
      try {
        await orgAccountRepository.updateOwner(caller.organizationId, data);
      } catch (err) {
        if (newLogo) await fileStorage.delete(newLogo);
        throw err;
      }
      if (newLogo && existing.logo) await fileStorage.delete(existing.logo);
    }
    return organizationsService.getById(caller.organizationId);
  },

  /** GET /api/organization/account: the caller's own login account. */
  async getAccount(caller: OrgCaller) {
    if (isOrganizationOwner(caller)) {
      const owner = await orgAccountRepository.findOwner(caller.organizationId);
      if (!owner) throw new NotFoundError("Organization not found");
      return formatAccount(owner, true);
    }
    const admin = await orgAccountRepository.findAdmin(caller.organizationId, caller.id);
    if (!admin) throw new NotFoundError("Admin not found");
    return formatAccount(admin, false);
  },

  /**
   * PUT /api/organization/account. Sub-admin: name, email, password of its own
   * admins row. Owner: email and password (name is the organization name,
   * edited through PUT /profile → 400 on name here).
   */
  async updateAccount(caller: OrgCaller, input: UpdateOrganizationAccountInput) {
    const owner = isOrganizationOwner(caller);
    if (owner && input.name !== undefined) {
      throw new BadRequestError("Validation failed", [
        { field: "name", message: "The organization name is changed with PUT /profile" },
      ]);
    }
    const existing = owner
      ? await orgAccountRepository.findOwner(caller.organizationId)
      : await orgAccountRepository.findAdmin(caller.organizationId, caller.id);
    if (!existing) throw new NotFoundError(owner ? "Organization not found" : "Admin not found");

    if (input.password !== undefined) await checkCurrentPassword(input.currentPassword, existing.password);
    if (input.email !== undefined && input.email !== existing.email) {
      const self = owner ? { organizationId: caller.organizationId } : { adminId: caller.id };
      if (await orgAccountRepository.emailTaken(input.email, self)) throw emailConflict();
    }

    const data: { name?: string; email?: string; password?: string } = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.email !== undefined) data.email = input.email;
    if (input.password !== undefined) data.password = await bcrypt.hash(input.password, 10);
    if (Object.keys(data).length === 0) return this.getAccount(caller);

    try {
      if (owner) {
        return formatAccount(await orgAccountRepository.updateOwner(caller.organizationId, data), true);
      }
      const updated = await orgAccountRepository.updateAdmin(caller.organizationId, caller.id, data);
      if (!updated) throw new NotFoundError("Admin not found");
      return formatAccount(updated, false);
    } catch (err) {
      // A concurrent write took the email between the check and the update.
      if (isUniqueViolation(err)) throw emailConflict();
      throw err;
    }
  },
};
