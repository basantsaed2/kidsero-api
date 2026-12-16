import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { catalogService } from "../../../modules/catalog/catalog.service";
import { DateRangeQuery, DepartmentTransactionsQuery } from "../../../modules/financial-app/financial-app.schema";
import { financialAppService } from "../../../modules/financial-app/financial-app.service";
import { ProductListQuery } from "../../../modules/catalog/catalog.schema";
import { PayoutListQuery } from "../../../modules/payouts/payouts.schema";
import { payoutsService } from "../../../modules/payouts/payouts.service";
import { purchasesService } from "../../../modules/purchases/purchases.service";
import { getDepartment } from "./context";

const id = (req: { params: Record<string, unknown> }) => req.params.id as string;

/** Financial department app (contract v1.3 Part 8). */
export const financialController = {
  // §8.1
  getProfile: handler(async (req, res) => {
    sendSuccess(res, await financialAppService.getProfile(getDepartment(req).departmentId));
  }),
  updateProfile: handler(async (req, res) => {
    sendSuccess(res, await financialAppService.updateProfile(getDepartment(req).departmentId, req.body));
  }),

  // §8.2
  dashboard: handler(async (req, res) => {
    const q = req.validatedQuery as DateRangeQuery;
    sendSuccess(res, await financialAppService.dashboard(getDepartment(req).departmentId, q.startDate, q.endDate));
  }),

  // §8.3
  listCategories: handler(async (req, res) => {
    sendSuccess(res, await catalogService.listCategories(getDepartment(req).departmentId, req.validatedQuery ?? {}));
  }),
  getCategory: handler(async (req, res) => {
    sendSuccess(res, await catalogService.getCategory(getDepartment(req).departmentId, id(req)));
  }),
  createCategory: handler(async (req, res) => {
    sendCreated(res, await catalogService.createCategory(getDepartment(req).departmentId, req.body));
  }),
  updateCategory: handler(async (req, res) => {
    sendSuccess(res, await catalogService.updateCategory(getDepartment(req).departmentId, id(req), req.body));
  }),
  removeCategory: handler(async (req, res) => {
    sendSuccess(res, await catalogService.removeCategory(getDepartment(req).departmentId, id(req)));
  }),

  // §8.4
  listProducts: handler(async (req, res) => {
    sendSuccess(res, await catalogService.listProducts(getDepartment(req).departmentId, (req.validatedQuery ?? {}) as ProductListQuery));
  }),
  getProduct: handler(async (req, res) => {
    sendSuccess(res, await catalogService.getProduct(getDepartment(req).departmentId, id(req)));
  }),
  createProduct: handler(async (req, res) => {
    sendCreated(res, await catalogService.createProduct(getDepartment(req).departmentId, req.body));
  }),
  updateProduct: handler(async (req, res) => {
    sendSuccess(res, await catalogService.updateProduct(getDepartment(req).departmentId, id(req), req.body));
  }),
  removeProduct: handler(async (req, res) => {
    sendSuccess(res, await catalogService.removeProduct(getDepartment(req).departmentId, id(req)));
  }),

  // §8.5
  scanBracelet: handler(async (req, res) => {
    sendSuccess(res, await purchasesService.scan(getDepartment(req).organizationId, req.body));
  }),
  rejectBracelet: handler(async (req, res) => {
    sendSuccess(res, await purchasesService.rejectBracelet(getDepartment(req).organizationId, req.body));
  }),
  pay: handler(async (req, res) => {
    const d = getDepartment(req);
    sendCreated(res, await purchasesService.pay(d.actor, d.departmentId, d.organizationId, req.body, req.idempotency));
  }),

  // §8.6
  wallet: handler(async (req, res) => {
    sendSuccess(res, await financialAppService.wallet(getDepartment(req).departmentId));
  }),
  transactions: handler(async (req, res) => {
    const q = (req.validatedQuery ?? {}) as DepartmentTransactionsQuery;
    sendSuccess(res, await financialAppService.transactions(getDepartment(req).departmentId, q));
  }),
  requestPayout: handler(async (req, res) => {
    const d = getDepartment(req);
    sendCreated(res, await payoutsService.request(d.actor, d.departmentId, req.body, "department", req.idempotency));
  }),
  listPayouts: handler(async (req, res) => {
    sendSuccess(res, await payoutsService.listForDepartment(getDepartment(req).departmentId, (req.validatedQuery ?? {}) as PayoutListQuery));
  }),

  // §8.7
  reports: handler(async (req, res) => {
    const q = req.validatedQuery as DateRangeQuery;
    sendSuccess(res, await purchasesService.report(getDepartment(req).departmentId, q.startDate, q.endDate));
  }),
};
