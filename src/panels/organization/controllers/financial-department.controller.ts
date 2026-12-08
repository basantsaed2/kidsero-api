import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { financialDepartmentsService } from "../../../modules/financial-departments/financial-departments.service";
import { PayoutListQuery } from "../../../modules/payouts/payouts.schema";
import { payoutsService } from "../../../modules/payouts/payouts.service";

function getOrgId(req: Request): string {
  if (!req.user?.organizationId) throw new UnauthorizedError("Organization context required");
  return req.user.organizationId;
}

const id = (req: Request) => req.params.id as string;

/** /api/organization/financial-departments (contract v1.3 §6.1). */
export const organizationFinancialDepartmentController = {
  list: handler(async (req, res) => {
    sendSuccess(res, await financialDepartmentsService.list(getOrgId(req), req.validatedQuery ?? {}));
  }),
  getById: handler(async (req, res) => {
    sendSuccess(res, await financialDepartmentsService.getById(getOrgId(req), id(req)));
  }),
  create: handler(async (req, res) => {
    sendCreated(res, await financialDepartmentsService.create(getOrgId(req), req.body));
  }),
  update: handler(async (req, res) => {
    sendSuccess(res, await financialDepartmentsService.update(getOrgId(req), id(req), req.body));
  }),
  remove: handler(async (req, res) => {
    sendSuccess(res, await financialDepartmentsService.remove(getOrgId(req), id(req)));
  }),

  /** POST /{id}/payouts: only for a department that is NOT outsource (403 otherwise). */
  requestPayout: handler(async (req, res) => {
    const organizationId = getOrgId(req);
    // 404 for another organization's department before anything else.
    await financialDepartmentsService.getById(organizationId, id(req));
    const actor = { panel: "organization" as const, id: req.user!.id };
    sendCreated(res, await payoutsService.request(actor, id(req), req.body, "organization", req.idempotency));
  }),

  listPayouts: handler(async (req, res) => {
    sendSuccess(
      res,
      await payoutsService.listForOrganizationDepartment(getOrgId(req), id(req), (req.validatedQuery ?? {}) as PayoutListQuery)
    );
  }),
};
