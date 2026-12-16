import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { orgTypesRepository } from "./org-types.repository";
import { CreateOrgTypeInput, UpdateOrgTypeInput } from "./org-types.schema";

export const orgTypesService = {
  async list(query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await orgTypesRepository.findMany({ skip, take: limit, search });
    return buildPaginatedResult(items, total, page, limit);
  },

  async getById(id: string) {
    const item = await orgTypesRepository.findById(id);
    if (!item) throw new NotFoundError("Organization type not found");
    return item;
  },

  create(input: CreateOrgTypeInput) {
    return orgTypesRepository.create(input);
  },

  async update(id: string, input: UpdateOrgTypeInput) {
    const existing = await orgTypesRepository.findById(id);
    if (!existing) throw new NotFoundError("Organization type not found");
    if (existing.code) throw new ConflictError("This organization type is built in and cannot be changed or deleted");
    return orgTypesRepository.update(id, input);
  },

  async remove(id: string) {
    const existing = await orgTypesRepository.findById(id);
    if (!existing) throw new NotFoundError("Organization type not found");
    if (existing.code) throw new ConflictError("This organization type is built in and cannot be changed or deleted");

    if (await orgTypesRepository.isInUse(id)) {
      throw new ConflictError("Organization type is in use and cannot be deleted");
    }

    await orgTypesRepository.delete(id);
    return {};
  },
};
