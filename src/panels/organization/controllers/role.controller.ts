import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { isAboneh } from "../../../core/middlewares/org-kind.middleware";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { rolesService } from "../../../modules/roles/roles.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}

export const organizationRoleController = {
  permissions(req: Request, res: Response, next: NextFunction): void {
    try {
      const orgId = getOrgId(req);
      const data = rolesService.getAssignablePermissions(orgId, isAboneh(req));
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await rolesService.list(orgId, (req.validatedQuery ?? {}) as {
        page?: number;
        limit?: number;
        search?: string;
      });
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await rolesService.getById(orgId, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await rolesService.create(orgId, req.body, isAboneh(req));
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await rolesService.update(orgId, req.params.id as string, req.body, isAboneh(req));
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await rolesService.remove(orgId, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
