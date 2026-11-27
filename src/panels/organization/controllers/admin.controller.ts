import { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { adminsService } from "../../../modules/admins/admins.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) {
    throw new UnauthorizedError("Organization context required");
  }
  return req.user.organizationId;
}

export const organizationAdminController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await adminsService.list(orgId, (req.validatedQuery ?? {}) as {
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
      const data = await adminsService.getById(orgId, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await adminsService.create(orgId, req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await adminsService.update(orgId, req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orgId = getOrgId(req);
      const data = await adminsService.remove(orgId, req.params.id as string, req.user?.id);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
