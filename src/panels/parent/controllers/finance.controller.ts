import { handler } from "../../../core/utils/handler";
import { sendCreated, sendSuccess } from "../../../core/utils/response";
import { parentCatalogService } from "../../../modules/catalog/parent-catalog.service";
import { ParentProductsQuery } from "../../../modules/catalog/parent-catalog.schema";
import { purchaseBlocksService } from "../../../modules/purchase-blocks/purchase-blocks.service";
import { purchaseLimitsService } from "../../../modules/purchase-limits/purchase-limits.service";
import { ParentPurchasesQuery } from "../../../modules/purchases/purchases.schema";
import { purchasesService } from "../../../modules/purchases/purchases.service";
import { WalletTransactionsQuery } from "../../../modules/wallets/wallets.schema";
import { walletsService } from "../../../modules/wallets/wallets.service";
import { parentsRepository } from "../../../modules/parents/parents.repository";
import { NotFoundError } from "../../../core/errors/app-error";
import { getParentId } from "./context";

const q = <T>(req: { validatedQuery?: Record<string, unknown> }) => (req.validatedQuery ?? {}) as T;

/** Parent app, financial features (contract v1.3 §9.2 – §9.5). Every route needs requireProPlan("financial"). */
export const parentFinanceController = {
  getWallet: handler(async (req, res) => {
    sendSuccess(res, await walletsService.get(getParentId(req), q<{ studentId: string }>(req).studentId));
  }),
  charge: handler(async (req, res) => {
    sendCreated(res, await walletsService.charge(getParentId(req), req.body, req.idempotency));
  }),
  walletTransactions: handler(async (req, res) => {
    sendSuccess(res, await walletsService.listTransactions(getParentId(req), q<WalletTransactionsQuery>(req)));
  }),

  departments: handler(async (req, res) => {
    sendSuccess(res, await parentCatalogService.listDepartments(getParentId(req)));
  }),
  departmentProducts: handler(async (req, res) => {
    sendSuccess(res, await parentCatalogService.listProducts(getParentId(req), req.params.id as string, q<ParentProductsQuery>(req)));
  }),
  departmentCategories: handler(async (req, res) => {
    sendSuccess(res, await parentCatalogService.listCategories(getParentId(req), req.params.id as string));
  }),

  createBlock: handler(async (req, res) => {
    sendCreated(res, await purchaseBlocksService.create(getParentId(req), req.body));
  }),
  listBlocks: handler(async (req, res) => {
    sendSuccess(res, await purchaseBlocksService.list(getParentId(req), q<{ studentId: string }>(req).studentId));
  }),
  removeBlock: handler(async (req, res) => {
    sendSuccess(res, await purchaseBlocksService.remove(getParentId(req), req.params.id as string));
  }),

  getPurchaseLimit: handler(async (req, res) => {
    sendSuccess(res, await purchaseLimitsService.get(getParentId(req), q<{ studentId: string }>(req).studentId));
  }),
  setPurchaseLimit: handler(async (req, res) => {
    sendSuccess(res, await purchaseLimitsService.set(getParentId(req), req.body));
  }),

  purchases: handler(async (req, res) => {
    const query = q<ParentPurchasesQuery>(req);
    if (!(await parentsRepository.isLinked(getParentId(req), query.studentId))) throw new NotFoundError("Student not found");
    sendSuccess(res, await purchasesService.listForStudent(query));
  }),
};
