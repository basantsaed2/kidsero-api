import bcrypt from "bcryptjs";
import { DriverType } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { fileStorage, replaceFileOnUpdate } from "../../core/utils/file-storage";
import { buildPaginatedResult, parsePagination } from "../../core/utils/pagination";
import { driversRepository } from "./drivers.repository";
import {
  CreateCoordinatorInput,
  CreateDriverInput,
  ImportDriverInput,
  UpdateCoordinatorInput,
  UpdateDriverInput,
} from "./drivers.schema";

function formatDriverOrCoordinator(
  record: {
    id: string;
    type: DriverType;
    name: string;
    phone: string;
    nationalId: string;
    licenseExpiryDate: string | null;
    licenseImage: string | null;
    driverImage: string | null;
    nationalIdImage: string | null;
  },
  type: DriverType
) {
  const base = {
    id: record.id,
    name: record.name,
    phone: record.phone,
    nationalId: record.nationalId,
    driverImage: fileStorage.getPublicUrl(record.driverImage),
    nationalIdImage: fileStorage.getPublicUrl(record.nationalIdImage),
  };

  if (type === "coordinator") {
    return base;
  }

  return {
    ...base,
    licenseExpiryDate: record.licenseExpiryDate,
    licenseImage: fileStorage.getPublicUrl(record.licenseImage),
  };
}

export const driversService = {
  async list(organizationId: string, type: DriverType, query: Record<string, unknown>) {
    const { page, limit, skip, search } = parsePagination(query);
    const { items, total } = await driversRepository.findMany(organizationId, type, {
      skip,
      take: limit,
      search,
    });
    return buildPaginatedResult(
      items.map((item) => formatDriverOrCoordinator(item, type)),
      total,
      page,
      limit
    );
  },

  async getById(organizationId: string, type: DriverType, id: string) {
    const record = await driversRepository.findById(organizationId, type, id);
    if (!record) {
      throw new NotFoundError(type === "driver" ? "Driver not found" : "Coordinator not found");
    }
    return formatDriverOrCoordinator(record, type);
  },

  async create(
    organizationId: string,
    type: DriverType,
    row: CreateDriverInput | CreateCoordinatorInput | ImportDriverInput
  ) {
    const input: CreateCoordinatorInput = row;
    const existingPhone = await driversRepository.findByPhoneGlobal(input.phone);
    if (existingPhone) {
      throw new ConflictError("Phone number already exists", [
        { field: "phone", message: "Phone number already exists" },
      ]);
    }

    const driverInput = row as ImportDriverInput & Partial<CreateDriverInput>;
    const savedFiles: string[] = [];

    try {
      let licenseImagePath: string | null = null;
      if (type === "driver" && driverInput.licenseImage) {
        licenseImagePath = await fileStorage.save("drivers", driverInput.licenseImage, "licenseImage");
        savedFiles.push(licenseImagePath);
      }

      let driverImagePath: string | null = null;
      if (input.driverImage) {
        driverImagePath = await fileStorage.save("drivers", input.driverImage, "driverImage");
        savedFiles.push(driverImagePath);
      }

      let nationalIdImagePath: string | null = null;
      if (input.nationalIdImage) {
        nationalIdImagePath = await fileStorage.save(
          "drivers",
          input.nationalIdImage,
          "nationalIdImage"
        );
        savedFiles.push(nationalIdImagePath);
      }

      const hashedPassword = await bcrypt.hash(input.password, 10);

      const created = await driversRepository.create(organizationId, {
        type,
        name: input.name,
        phone: input.phone,
        password: hashedPassword,
        nationalId: input.nationalId,
        licenseExpiryDate: type === "driver" ? driverInput.licenseExpiryDate : null,
        licenseImage: licenseImagePath,
        driverImage: driverImagePath,
        nationalIdImage: nationalIdImagePath,
      });

      return formatDriverOrCoordinator(created, type);
    } catch (err) {
      await Promise.all(savedFiles.map((f) => fileStorage.delete(f)));
      throw err;
    }
  },

  async update(
    organizationId: string,
    type: DriverType,
    id: string,
    input: UpdateDriverInput | UpdateCoordinatorInput
  ) {
    const existing = await driversRepository.findById(organizationId, type, id);
    if (!existing) {
      throw new NotFoundError(type === "driver" ? "Driver not found" : "Coordinator not found");
    }

    if (input.phone !== undefined && input.phone !== existing.phone) {
      const existingPhone = await driversRepository.findByPhoneGlobal(input.phone);
      if (existingPhone && existingPhone.id !== id) {
        throw new ConflictError("Phone number already exists", [
          { field: "phone", message: "Phone number already exists" },
        ]);
      }
    }

    const driverInput = input as UpdateDriverInput;

    const nextLicenseImage =
      type === "driver"
        ? await replaceFileOnUpdate("drivers", driverInput.licenseImage, existing.licenseImage, "licenseImage")
        : existing.licenseImage;

    const nextDriverImage = await replaceFileOnUpdate(
      "drivers",
      input.driverImage,
      existing.driverImage,
      "driverImage"
    );

    const nextNationalIdImage = await replaceFileOnUpdate(
      "drivers",
      input.nationalIdImage,
      existing.nationalIdImage,
      "nationalIdImage"
    );

    const updateData: Parameters<typeof driversRepository.update>[2] = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.phone !== undefined) updateData.phone = input.phone;
    if (input.nationalId !== undefined) updateData.nationalId = input.nationalId;
    if (input.password !== undefined) {
      updateData.password = await bcrypt.hash(input.password, 10);
    }
    if (type === "driver") {
      if (driverInput.licenseExpiryDate !== undefined) {
        updateData.licenseExpiryDate = driverInput.licenseExpiryDate;
      }
      if (driverInput.licenseImage !== undefined && driverInput.licenseImage !== null) {
        updateData.licenseImage = nextLicenseImage;
      }
    }
    if (input.driverImage !== undefined && input.driverImage !== null) {
      updateData.driverImage = nextDriverImage;
    }
    if (input.nationalIdImage !== undefined && input.nationalIdImage !== null) {
      updateData.nationalIdImage = nextNationalIdImage;
    }

    const updated = await driversRepository.update(organizationId, id, updateData);
    return formatDriverOrCoordinator(updated, type);
  },

  async remove(organizationId: string, type: DriverType, id: string) {
    const existing = await driversRepository.findById(organizationId, type, id);
    if (!existing) {
      throw new NotFoundError(type === "driver" ? "Driver not found" : "Coordinator not found");
    }

    if (await driversRepository.isInUse(organizationId, id)) {
      throw new ConflictError(
        `${type === "driver" ? "Driver" : "Coordinator"} is assigned to trips or has recorded activity and cannot be deleted`
      );
    }

    await driversRepository.delete(organizationId, id);
    if (existing.licenseImage) await fileStorage.delete(existing.licenseImage);
    if (existing.driverImage) await fileStorage.delete(existing.driverImage);
    if (existing.nationalIdImage) await fileStorage.delete(existing.nationalIdImage);
    return {};
  },
};
