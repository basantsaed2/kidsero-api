import { EntityStatus } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { vehicleTypesRepository } from "./vehicle-types.repository";
import { CreateVehicleTypeInput, UpdateVehicleTypeInput } from "./vehicle-types.schema";

export const vehicleTypesService = {
  async list(query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const status =
      query.status === "active" || query.status === "inActive"
        ? (query.status as EntityStatus)
        : undefined;
    const { items, total } = await vehicleTypesRepository.findMany({ skip, take: limit, search, status });
    return buildPaginatedResult(items, total, page, limit);
  },

  listActiveForOrg() {
    return vehicleTypesRepository.findAllActive();
  },

  async getById(id: string) {
    const item = await vehicleTypesRepository.findById(id);
    if (!item) throw new NotFoundError("Vehicle type not found");
    return item;
  },

  create(input: CreateVehicleTypeInput) {
    return vehicleTypesRepository.create(input);
  },

  async update(id: string, input: UpdateVehicleTypeInput) {
    const existing = await vehicleTypesRepository.findById(id);
    if (!existing) throw new NotFoundError("Vehicle type not found");
    return vehicleTypesRepository.update(id, input);
  },

  async remove(id: string) {
    const existing = await vehicleTypesRepository.findById(id);
    if (!existing) throw new NotFoundError("Vehicle type not found");

    if (await vehicleTypesRepository.isInUse(id)) {
      throw new ConflictError("Vehicle type is in use and cannot be deleted");
    }

    await vehicleTypesRepository.delete(id);
    return {};
  },
};
