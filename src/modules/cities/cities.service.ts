import { BadRequestError, ConflictError, NotFoundError } from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { citiesRepository } from "./cities.repository";
import { CreateCityInput, UpdateCityInput } from "./cities.schema";

function formatCity(city: {
  id: string;
  name: string;
  nameAr: string;
  countryId: string;
  country: { name: string; nameAr: string };
}) {
  return {
    id: city.id,
    name: city.name,
    nameAr: city.nameAr,
    countryId: city.countryId,
    countryName: city.country.name,
    countryNameAr: city.country.nameAr,
  };
}

export const citiesService = {
  async list(query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const countryId = typeof query.countryId === "string" && query.countryId ? query.countryId : undefined;
    const { items, total } = await citiesRepository.findMany({ skip, take: limit, search, countryId });
    return buildPaginatedResult(items.map(formatCity), total, page, limit);
  },

  async getById(id: string) {
    const city = await citiesRepository.findById(id);
    if (!city) throw new NotFoundError("City not found");
    return formatCity(city);
  },

  async create(input: CreateCityInput) {
    const country = await citiesRepository.countryExists(input.countryId);
    if (!country) {
      throw new BadRequestError("Validation failed", [
        { field: "countryId", message: "Country not found" },
      ]);
    }
    const created = await citiesRepository.create(input);
    return formatCity(created);
  },

  async update(id: string, input: UpdateCityInput) {
    const existing = await citiesRepository.findById(id);
    if (!existing) throw new NotFoundError("City not found");

    if (input.countryId !== undefined) {
      const country = await citiesRepository.countryExists(input.countryId);
      if (!country) {
        throw new BadRequestError("Validation failed", [
          { field: "countryId", message: "Country not found" },
        ]);
      }
    }

    const updated = await citiesRepository.update(id, input);
    return formatCity(updated);
  },

  async remove(id: string) {
    const existing = await citiesRepository.findById(id);
    if (!existing) throw new NotFoundError("City not found");

    if (await citiesRepository.isInUse(id)) {
      throw new ConflictError("City is in use and cannot be deleted");
    }

    await citiesRepository.delete(id);
    return {};
  },
};
