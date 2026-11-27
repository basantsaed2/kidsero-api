import { EntityStatus } from "@prisma/client";
import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { CreateVehicleTypeInput, UpdateVehicleTypeInput } from "./vehicle-types.schema";

export const vehicleTypesRepository = {
  async findMany(opts: {
    skip: number;
    take: number;
    search?: string | undefined;
    status?: EntityStatus | undefined;
  }) {
    const where: Record<string, unknown> = {};
    if (opts.status) {
      where.status = opts.status;
    }
    if (opts.search) {
      where.OR = [
        { name: { contains: opts.search } },
        { nameAr: { contains: opts.search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.vehicleType.findMany({
        where,
        skip: opts.skip,
        take: opts.take,
        orderBy: { createdAt: "desc" },
        select: { id: true, name: true, nameAr: true, capacity: true, status: true },
      }),
      prisma.vehicleType.count({ where }),
    ]);

    return { items, total };
  },

  findAllActive() {
    return prisma.vehicleType.findMany({
      where: { status: "active" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, nameAr: true },
    });
  },

  findById(id: string) {
    return prisma.vehicleType.findUnique({
      where: { id },
      select: { id: true, name: true, nameAr: true, capacity: true, status: true },
    });
  },

  create(data: CreateVehicleTypeInput) {
    return prisma.vehicleType.create({
      data,
      select: { id: true, name: true, nameAr: true, capacity: true, status: true },
    });
  },

  update(id: string, data: UpdateVehicleTypeInput) {
    return prisma.vehicleType.update({
      where: { id },
      data: pickDefined(data) as Parameters<typeof prisma.vehicleType.update>[0]["data"],
      select: { id: true, name: true, nameAr: true, capacity: true, status: true },
    });
  },

  async isInUse(id: string): Promise<boolean> {
    const count = await prisma.vehicle.count({ where: { vehicleTypeId: id } });
    return count > 0;
  },

  delete(id: string) {
    return prisma.vehicleType.delete({ where: { id } });
  },
};
