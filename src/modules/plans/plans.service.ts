import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { plansRepository } from "./plans.repository";
import { AssignPlanInput, CreatePlanInput, UpdatePlanInput } from "./plans.schema";

function formatPlan(plan: {
  id: string;
  name: string;
  nameAr: string;
  pricePerStudent: unknown;
  pricePerVehicle: unknown;
  features: unknown;
  featuresAr: unknown;
  freeStudentLimit: number;
  freeVehicleLimit: number;
}) {
  return {
    id: plan.id,
    name: plan.name,
    nameAr: plan.nameAr,
    pricePerStudent: Number(plan.pricePerStudent),
    pricePerVehicle: Number(plan.pricePerVehicle),
    features: Array.isArray(plan.features) ? (plan.features as string[]) : [],
    featuresAr: Array.isArray(plan.featuresAr) ? (plan.featuresAr as string[]) : [],
    freeStudentLimit: plan.freeStudentLimit,
    freeVehicleLimit: plan.freeVehicleLimit,
  };
}

export const plansService = {
  async list(query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await plansRepository.findMany({ skip, take: limit, search });
    return buildPaginatedResult(items.map(formatPlan), total, page, limit);
  },

  /** GET /plan/select (contract v1.4 §10). Plans have no status: every plan is returned. */
  async listForSelect() {
    const plans = await plansRepository.findForSelect();
    return plans.map((p) => ({ id: p.id, name: p.name, nameAr: p.nameAr }));
  },

  async getById(id: string) {
    const plan = await plansRepository.findById(id);
    if (!plan) throw new NotFoundError("Plan not found");
    return formatPlan(plan);
  },

  async create(input: CreatePlanInput) {
    const created = await plansRepository.create(input);
    return formatPlan(created);
  },

  async update(id: string, input: UpdatePlanInput) {
    const existing = await plansRepository.findById(id);
    if (!existing) throw new NotFoundError("Plan not found");
    const updated = await plansRepository.update(id, input);
    return formatPlan(updated);
  },

  async remove(id: string) {
    const existing = await plansRepository.findById(id);
    if (!existing) throw new NotFoundError("Plan not found");

    if (await plansRepository.isInUse(id)) {
      throw new ConflictError("Plan is in use and cannot be deleted");
    }

    await plansRepository.delete(id);
    return {};
  },

  async listSubscribers() {
    const { subscribers, organizationsWithoutPlan } =
      await plansRepository.findSubscribersAndUnsubscribedOrgs();

    return {
      subscribers: subscribers.map((org) => ({
        id: org.id,
        name: org.name,
        nameAr: org.nameAr,
        email: org.email,
        phone: org.phone,
        logo: fileStorage.getPublicUrl(org.logo),
        status: org.status,
        plan: org.plan ? formatPlan(org.plan) : null,
      })),
      organizationsWithoutPlan: organizationsWithoutPlan.map((org) => ({
        id: org.id,
        name: org.name,
        nameAr: org.nameAr,
        email: org.email,
        phone: org.phone,
        logo: fileStorage.getPublicUrl(org.logo),
        status: org.status,
      })),
    };
  },

  async assignPlan(input: AssignPlanInput) {
    const [org, plan] = await Promise.all([
      plansRepository.findOrganizationById(input.organizationId),
      plansRepository.findById(input.planId),
    ]);
    if (!org) throw new NotFoundError("Organization not found");
    if (!plan) throw new NotFoundError("Plan not found");

    const updated = await plansRepository.assignPlanToOrganization(input.organizationId, input.planId);
    return {
      id: updated.id,
      name: updated.name,
      nameAr: updated.nameAr,
      email: updated.email,
      phone: updated.phone,
      logo: fileStorage.getPublicUrl(updated.logo),
      status: updated.status,
      plan: updated.plan ? formatPlan(updated.plan) : null,
    };
  },
};
