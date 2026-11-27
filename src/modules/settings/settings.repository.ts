import { prisma } from "../../prisma/client";
import { pickDefined } from "../../core/utils/object";
import { CreateSettingsInput, UpdateSettingsInput } from "./settings.schema";

export const settingsRepository = {
  findSingleton() {
    return prisma.settings.findFirst();
  },

  create(data: CreateSettingsInput) {
    return prisma.settings.create({ data });
  },

  update(id: string, data: UpdateSettingsInput) {
    return prisma.settings.update({
      where: { id },
      data: pickDefined(data) as Parameters<typeof prisma.settings.update>[0]["data"],
    });
  },
};
