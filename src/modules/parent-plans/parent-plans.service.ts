import { ParentPlan } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { moneyToNumber } from "../../core/utils/money";
import { getTodayDate } from "../trips/trip-dates";
import { parentPlansRepository } from "./parent-plans.repository";
import { CreateParentPlanInput, ParentPlanListQuery, UpdateParentPlanInput } from "./parent-plans.schema";

/** Super admin shape (contract v1.3 §5.3): the request keys plus id. */
export function formatParentPlan(plan: ParentPlan) {
  return {
    id: plan.id,
    name: plan.name,
    nameAr: plan.nameAr,
    description: plan.description,
    descriptionAr: plan.descriptionAr,
    price: moneyToNumber(plan.price),
    durationDays: plan.durationDays,
    includesFinancial: plan.includesFinancial,
    includesTracking: plan.includesTracking,
    status: plan.status,
  };
}

/** Parent app shape (contract v1.3 §9.1): no status (only active plans are listed). */
export function formatParentPlanForParent(plan: ParentPlan) {
  const { status: _status, ...rest } = formatParentPlan(plan);
  return rest;
}

export const parentPlansService = {
  async list(query: ParentPlanListQuery) {
    const { page, limit, skip, search } = parsePagination(query as Record<string, unknown>);
    const { items, total } = await parentPlansRepository.findMany({ skip, take: limit, search, status: query.status });
    return buildPaginatedResult(items.map(formatParentPlan), total, page, limit);
  },

  async getById(id: string) {
    const plan = await parentPlansRepository.findById(id);
    if (!plan) throw new NotFoundError("Parent plan not found");
    return formatParentPlan(plan);
  },

  async create(input: CreateParentPlanInput) {
    return formatParentPlan(await parentPlansRepository.create(input));
  },

  /** Plan edits never change existing subscriptions (they hold a snapshot). */
  async update(id: string, input: UpdateParentPlanInput) {
    const existing = await parentPlansRepository.findById(id);
    if (!existing) throw new NotFoundError("Parent plan not found");
    return formatParentPlan(await parentPlansRepository.update(id, input));
  },

  async remove(id: string) {
    const existing = await parentPlansRepository.findById(id);
    if (!existing) throw new NotFoundError("Parent plan not found");
    if (await parentPlansRepository.hasActiveSubscription(id, getTodayDate())) {
      throw new ConflictError("A parent has an active subscription on this plan");
    }
    await parentPlansRepository.delete(id);
    return {};
  },

  /** GET /api/parents/parent-plans: active plans only, no pro check. */
  async listActiveForParent() {
    const plans = await parentPlansRepository.findActive();
    return plans.map(formatParentPlanForParent);
  },
};
