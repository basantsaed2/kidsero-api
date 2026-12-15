import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { vehiclesRepository } from "./vehicles.repository";
import { CreateVehicleInput, ImportVehicleInput, UpdateVehicleInput } from "./vehicles.schema";

function formatVehicle(vehicle: {
  id: string;
  busNum: string;
  plateNum: string;
  maxSeats: number;
  licenseImage: string | null;
  licenseExpiryDate: string;
  vehicleTypeId: string;
  busImage: string | null;
  vehicleType: { name: string; nameAr: string };
}) {
  return {
    id: vehicle.id,
    busNum: vehicle.busNum,
    plateNum: vehicle.plateNum,
    maxSeats: vehicle.maxSeats,
    licenseImage: fileStorage.getPublicUrl(vehicle.licenseImage),
    licenseExpiryDate: vehicle.licenseExpiryDate,
    vehicleTypeId: vehicle.vehicleTypeId,
    vehicleTypeName: vehicle.vehicleType.name,
    vehicleTypeNameAr: vehicle.vehicleType.nameAr,
    busImage: fileStorage.getPublicUrl(vehicle.busImage),
  };
}

export const vehiclesService = {
  async list(organizationId: string, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const vehicleTypeId =
      typeof query.vehicleTypeId === "string" && query.vehicleTypeId
        ? query.vehicleTypeId
        : undefined;

    const { items, total } = await vehiclesRepository.findMany(organizationId, {
      skip,
      take: limit,
      search,
      vehicleTypeId,
    });

    return buildPaginatedResult(items.map(formatVehicle), total, page, limit);
  },

  async getById(organizationId: string, id: string) {
    const vehicle = await vehiclesRepository.findById(organizationId, id);
    if (!vehicle) throw new NotFoundError("Vehicle not found");
    return formatVehicle(vehicle);
  },

  /** licenseImage is required by the create endpoint's schema; only an import omits it. */
  async create(organizationId: string, row: CreateVehicleInput | ImportVehicleInput) {
    const input: ImportVehicleInput & Partial<CreateVehicleInput> = row;
    const activeType = await vehiclesRepository.findActiveVehicleType(input.vehicleTypeId);
    if (!activeType) {
      throw new BadRequestError("Validation failed", [
        { field: "vehicleTypeId", message: "Vehicle type not found or inactive" },
      ]);
    }

    const dup = await vehiclesRepository.findDuplicate(
      organizationId,
      input.plateNum,
      input.busNum
    );
    if (dup) {
      const field = dup.plateNum === input.plateNum ? "plateNum" : "busNum";
      throw new ConflictError("Vehicle already exists", [
        { field, message: `${field} already exists` },
      ]);
    }

    const licenseImagePath = input.licenseImage
      ? await fileStorage.save("vehicles", input.licenseImage, "licenseImage")
      : null;
    let busImagePath: string | null = null;
    try {
      if (input.busImage) {
        busImagePath = await fileStorage.save("vehicles", input.busImage, "busImage");
      }

      const created = await vehiclesRepository.create(organizationId, {
        busNum: input.busNum,
        plateNum: input.plateNum,
        maxSeats: input.maxSeats,
        licenseImage: licenseImagePath,
        licenseExpiryDate: input.licenseExpiryDate,
        vehicleTypeId: input.vehicleTypeId,
        busImage: busImagePath,
      });

      return formatVehicle(created);
    } catch (err) {
      if (licenseImagePath) await fileStorage.delete(licenseImagePath);
      if (busImagePath) await fileStorage.delete(busImagePath);
      throw err;
    }
  },

  async update(organizationId: string, id: string, input: UpdateVehicleInput) {
    const existing = await vehiclesRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Vehicle not found");

    if (input.vehicleTypeId !== undefined) {
      const activeType = await vehiclesRepository.findActiveVehicleType(input.vehicleTypeId);
      if (!activeType) {
        throw new BadRequestError("Validation failed", [
          { field: "vehicleTypeId", message: "Vehicle type not found or inactive" },
        ]);
      }
    }

    const nextPlate = input.plateNum ?? existing.plateNum;
    const nextBus = input.busNum ?? existing.busNum;
    if (input.plateNum !== undefined || input.busNum !== undefined) {
      const dup = await vehiclesRepository.findDuplicate(organizationId, nextPlate, nextBus, id);
      if (dup) {
        const field = dup.plateNum === nextPlate ? "plateNum" : "busNum";
        throw new ConflictError("Vehicle already exists", [
          { field, message: `${field} already exists` },
        ]);
      }
    }

    const nextLicenseImage = await replaceFileOnUpdate(
      "vehicles",
      input.licenseImage,
      existing.licenseImage,
      "licenseImage"
    );
    const nextBusImage = await replaceFileOnUpdate(
      "vehicles",
      input.busImage,
      existing.busImage,
      "busImage"
    );

    const updateData: Parameters<typeof vehiclesRepository.update>[2] = {};
    if (input.busNum !== undefined) updateData.busNum = input.busNum;
    if (input.plateNum !== undefined) updateData.plateNum = input.plateNum;
    if (input.maxSeats !== undefined) updateData.maxSeats = input.maxSeats;
    if (input.licenseExpiryDate !== undefined) updateData.licenseExpiryDate = input.licenseExpiryDate;
    if (input.vehicleTypeId !== undefined) updateData.vehicleTypeId = input.vehicleTypeId;
    if (input.licenseImage !== undefined && input.licenseImage !== null && nextLicenseImage) {
      updateData.licenseImage = nextLicenseImage;
    }
    if (input.busImage !== undefined && input.busImage !== null) {
      updateData.busImage = nextBusImage;
    }

    const updated = await vehiclesRepository.update(organizationId, id, updateData);
    return formatVehicle(updated);
  },

  async remove(organizationId: string, id: string) {
    const existing = await vehiclesRepository.findById(organizationId, id);
    if (!existing) throw new NotFoundError("Vehicle not found");

    if (await vehiclesRepository.isInUse(organizationId, id)) {
      throw new ConflictError("Vehicle is assigned to trips and cannot be deleted");
    }

    await vehiclesRepository.delete(organizationId, id);
    if (existing.licenseImage) await fileStorage.delete(existing.licenseImage);
    if (existing.busImage) await fileStorage.delete(existing.busImage);
    return {};
  },
};
