import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { prisma } from "../../prisma/client";
import { UnauthorizedError } from "../errors/app-error";
import { PermissionAction } from "../../config/constants";

export type PanelType = "superadmin" | "organization" | "driver" | "parent" | "financial";

export interface JwtPayload {
  sub: string;
  panel: PanelType;
  organizationId?: string;
  jti: string;
  iat?: number;
  exp?: number;
}

export interface UserPermission {
  name: string;
  actions: PermissionAction[];
}

export interface AuthenticatedUser {
  id: string;
  panel: PanelType;
  organizationId: string | null;
  jti: string;
  exp: number | undefined;
  isFullAccess: boolean;
  permissions: UserPermission[];
  /** Organization panel only: "aboneh", or null for a school (contract v1.7). */
  orgTypeCode?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      validatedQuery?: Record<string, unknown>;
    }
  }
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedError("Missing or invalid authorization token");
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedError("Missing or invalid authorization token");
    }

    req.user = await verifyAccessToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Verifies an access token with the rules every entry point shares (HTTP and
 * the Socket.IO handshake): HS256 signature and expiry, revoked jti, the
 * account still exists, and its organization is still active. Throws
 * UnauthorizedError otherwise.
 */
export async function verifyAccessToken(token: string): Promise<AuthenticatedUser> {
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] }) as JwtPayload;
  } catch {
    throw new UnauthorizedError("Invalid or expired token");
  }

  if (!decoded.sub || !decoded.panel || !decoded.jti) {
    throw new UnauthorizedError("Invalid token payload");
  }

  const revoked = await prisma.revokedToken.findUnique({
    where: { jti: decoded.jti },
    select: { id: true },
  });
  if (revoked) {
    throw new UnauthorizedError("Token has been invalidated");
  }

  let isFullAccess = false;
  let permissions: UserPermission[] = [];
  let organizationId: string | null = decoded.organizationId ?? null;
  let orgTypeCode: string | null = null;

  if (decoded.panel === "superadmin") {
    const admin = await prisma.admin.findFirst({
      where: { id: decoded.sub, organizationId: null },
      include: {
        role: {
          include: { permissions: true },
        },
      },
    });
    if (!admin) {
      throw new UnauthorizedError("Account no longer exists");
    }
    permissions = admin.role.permissions.map((p) => ({
      name: p.resource,
      actions: Array.isArray(p.actions) ? (p.actions as PermissionAction[]) : [],
    }));
    // Super admin with empty role permissions (or root Super Admin role) has full access per section 0.8
    isFullAccess = permissions.length === 0;
  } else if (decoded.panel === "organization") {
    if (!organizationId) {
      throw new UnauthorizedError("Organization context missing in token");
    }

    if (decoded.sub === organizationId) {
      const org = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, status: true, orgType: { select: { code: true } } },
      });
      if (!org) {
        throw new UnauthorizedError("Organization no longer exists");
      }
      if (org.status !== "active") {
        throw new UnauthorizedError("Organization account is inactive");
      }
      isFullAccess = true;
      orgTypeCode = org.orgType?.code ?? null;
    } else {
      const admin = await prisma.admin.findFirst({
        where: { id: decoded.sub, organizationId },
        include: {
          organization: { select: { status: true, orgType: { select: { code: true } } } },
          role: {
            include: { permissions: true },
          },
        },
      });
      if (!admin) {
        throw new UnauthorizedError("Account no longer exists");
      }
      if (admin.organization?.status !== "active") {
        throw new UnauthorizedError("Organization account is inactive");
      }
      orgTypeCode = admin.organization.orgType?.code ?? null;
      permissions = admin.role.permissions.map((p) => ({
        name: p.resource,
        actions: Array.isArray(p.actions) ? (p.actions as PermissionAction[]) : [],
      }));
    }
  } else if (decoded.panel === "driver") {
    const driver = await prisma.driver.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        organizationId: true,
        organization: { select: { status: true } },
      },
    });
    if (!driver) {
      throw new UnauthorizedError("Driver account no longer exists");
    }
    if (driver.organization.status !== "active") {
      throw new UnauthorizedError("Organization account is inactive");
    }
    organizationId = driver.organizationId;
  } else if (decoded.panel === "parent") {
    // Parents are platform-wide accounts: no organization context.
    const parent = await prisma.parent.findUnique({
      where: { id: decoded.sub },
      select: { id: true },
    });
    if (!parent) {
      throw new UnauthorizedError("Parent account no longer exists");
    }
    organizationId = null;
  } else if (decoded.panel === "financial") {
    // Financial department app (contract v1.3 Part 8): the department belongs
    // to one organization, which must still be active.
    const department = await prisma.financialDepartment.findUnique({
      where: { id: decoded.sub },
      select: { id: true, organizationId: true, organization: { select: { status: true } } },
    });
    if (!department) {
      throw new UnauthorizedError("Financial department account no longer exists");
    }
    if (department.organization.status !== "active") {
      throw new UnauthorizedError("Organization account is inactive");
    }
    organizationId = department.organizationId;
  } else {
    throw new UnauthorizedError("Invalid token payload");
  }

  return {
    id: decoded.sub,
    panel: decoded.panel,
    organizationId,
    jti: decoded.jti,
    exp: decoded.exp,
    isFullAccess,
    permissions,
    orgTypeCode,
  };
}
