import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { countriesRepository } from "./countries.repository";
import { CreateCountryInput, UpdateCountryInput } from "./countries.schema";

export const countriesService = {
  async list(query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await countriesRepository.findMany({ skip, take: limit, search });
    return buildPaginatedResult(items, total, page, limit);
  },

  async getById(id: string) {
    const country = await countriesRepository.findById(id);
    if (!country) throw new NotFoundError("Country not found");
    return country;
  },

  create(input: CreateCountryInput) {
    return countriesRepository.create(input);
  },

  async update(id: string, input: UpdateCountryInput) {
    const existing = await countriesRepository.findById(id);
    if (!existing) throw new NotFoundError("Country not found");
    return countriesRepository.update(id, input);
  },

  async remove(id: string) {
    const existing = await countriesRepository.findById(id);
    if (!existing) throw new NotFoundError("Country not found");

    if (await countriesRepository.isInUse(id)) {
      throw new ConflictError("Country is in use and cannot be deleted");
    }

    await countriesRepository.delete(id);
    return {};
  },
};
