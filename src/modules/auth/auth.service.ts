import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { SignOptions } from "jsonwebtoken";
import { env } from "../../config/env";
import { ORGANIZATION_PERMISSIONS, PermissionAction } from "../../config/constants";
import { ForbiddenError, UnauthorizedError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { JwtPayload } from "../../core/middlewares/auth.middleware";
import { authRepository } from "./auth.repository";
import { DriverLoginInput, EmailLoginInput } from "./auth.schema";
import type { TokenPanel } from "@prisma/client";
import { deviceFromAuthInput, type ParentLoginInput } from "../parents/parents.schema";
import { registerParentDeviceSafely } from "../parents/parent-devices";
import { prisma } from "../../prisma/client";

const INVALID_CREDENTIALS_MSG = "Invalid credentials";

function signToken(payload: Omit<JwtPayload, "iat" | "exp">): string {
  const options: SignOptions = {
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN as Exclude<SignOptions["expiresIn"], undefined>,
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

export const authService = {
  async loginSuperAdmin(input: EmailLoginInput) {
    const admin = await authRepository.findSuperAdminByEmail(input.email);
    if (!admin) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }

    const valid = await bcrypt.compare(input.password, admin.password);
    if (!valid) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }

    const permissions = admin.role.permissions.map((p) => ({
      name: p.resource,
      actions: Array.isArray(p.actions) ? (p.actions as PermissionAction[]) : [],
    }));

    const token = signToken({
      sub: admin.id,
      panel: "superadmin",
      jti: crypto.randomUUID(),
    });

    return {
      user: {
        email: admin.email,
        username: admin.name,
        permissions,
        rolename: admin.role.name,
        rolenameAr: admin.role.nameAr ?? null,
      },
      token,
    };
  },

  async loginOrganization(input: EmailLoginInput) {
    // 1. Check organizations table first (owner with all org permissions)
    const org = await authRepository.findOrganizationByEmail(input.email);
    if (org) {
      const valid = await bcrypt.compare(input.password, org.password);
      if (!valid) {
        throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
      }
      if (org.status !== "active") {
        throw new ForbiddenError("Organization account is inactive");
      }

      const token = signToken({
        sub: org.id,
        panel: "organization",
        organizationId: org.id,
        jti: crypto.randomUUID(),
      });

      return {
        user: {
          email: org.email,
          username: org.name,
          permissions: ORGANIZATION_PERMISSIONS.map((p) => ({
            name: p.name,
            actions: [...p.actions],
          })),
          rolename: "Owner",
          rolenameAr: "المالك",
        },
        token,
      };
    }

    // 2. Check admins table (org sub-admin)
    const admin = await authRepository.findOrgAdminByEmail(input.email);
    if (!admin || !admin.organizationId) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }

    const valid = await bcrypt.compare(input.password, admin.password);
    if (!valid) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }
    if (!admin.organization || admin.organization.status !== "active") {
      throw new ForbiddenError("Organization account is inactive");
    }

    const permissions = admin.role.permissions.map((p) => ({
      name: p.resource,
      actions: Array.isArray(p.actions) ? (p.actions as PermissionAction[]) : [],
    }));

    const token = signToken({
      sub: admin.id,
      panel: "organization",
      organizationId: admin.organizationId,
      jti: crypto.randomUUID(),
    });

    return {
      user: {
        email: admin.email,
        username: admin.name,
        permissions,
        rolename: admin.role.name,
        rolenameAr: admin.role.nameAr ?? null,
      },
      token,
    };
  },

  async loginDriver(input: DriverLoginInput) {
    const driver = await authRepository.findDriverByPhone(input.phone);
    if (!driver) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }

    const valid = await bcrypt.compare(input.password, driver.password);
    if (!valid) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }
    if (driver.organization.status !== "active") {
      throw new ForbiddenError("Organization account is inactive");
    }

    const token = signToken({
      sub: driver.id,
      panel: "driver",
      organizationId: driver.organizationId,
      jti: crypto.randomUUID(),
    });

    return {
      user: {
        id: driver.id,
        name: driver.name,
        phone: driver.phone,
        image: fileStorage.getPublicUrl(driver.driverImage),
        role: driver.type,
      },
      token,
    };
  },

  async logoutDriver(jti: string, exp?: number) {
    return authService.revokeSession("driver", jti, exp);
  },

  /** Parent app login (contract v2 §4.2). Same generic 401 for any wrong credential. */
  async loginParent(input: ParentLoginInput) {
    const parent = await authRepository.findParentByPhone(input.phone);
    if (!parent) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }
    const valid = await bcrypt.compare(input.password, parent.password);
    if (!valid) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MSG);
    }
    // Extension: register the device only after the credentials are verified.
    const device = deviceFromAuthInput(input);
    if (device) {
      await registerParentDeviceSafely(prisma, parent.id, device);
    }
    return authService.issueParentSession(parent);
  },

  /** Builds the login/signup response for a parent (contract v2 §4.1 / §4.2). */
  issueParentSession(parent: { id: string; name: string; phone: string; image: string | null }) {
    const token = signToken({
      sub: parent.id,
      panel: "parent",
      jti: crypto.randomUUID(),
    });
    return {
      user: {
        id: parent.id,
        name: parent.name,
        phone: parent.phone,
        image: fileStorage.getPublicUrl(parent.image),
      },
      token,
    };
  },

  async logoutParent(jti: string, exp?: number) {
    return authService.revokeSession("parent", jti, exp);
  },

  async revokeSession(panel: TokenPanel, jti: string, exp?: number) {
    const expiresAt = exp
      ? new Date(exp * 1000)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await authRepository.revokeToken(jti, panel, expiresAt);
    return {};
  },
};
