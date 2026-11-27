import { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { rolesService } from "../../../modules/roles/roles.service";

export const superadminRoleController = {
  permissions(_req: Request, res: Response, next: NextFunction): void {
    try {
      const data = rolesService.getAssignablePermissions(null);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await rolesService.list(null, (req.validatedQuery ?? {}) as {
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
      const data = await rolesService.getById(null, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await rolesService.create(null, req.body);
      sendCreated(res, data);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await rolesService.update(null, req.params.id as string, req.body);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await rolesService.remove(null, req.params.id as string);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
};
