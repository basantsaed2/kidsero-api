import { DEFAULT_SETTINGS } from "../../config/constants";
import { ConflictError, NotFoundError } from "../../core/errors/app-error";
import { settingsRepository } from "./settings.repository";
import { CreateSettingsInput, UpdateSettingsInput } from "./settings.schema";

function formatSettings(row: {
  cuttingDate: string;
  dueDuration: number;
  collectDate: string;
}) {
  return {
    cuttingDate: row.cuttingDate,
    dueDuration: row.dueDuration,
    collectDate: row.collectDate,
  };
}

export const settingsService = {
  async get() {
    const existing = await settingsRepository.findSingleton();
    if (!existing) {
      throw new NotFoundError("Settings not initialized");
    }
    return formatSettings(existing);
  },

  async create(input: CreateSettingsInput) {
    const existing = await settingsRepository.findSingleton();
    if (existing) {
      throw new ConflictError("Settings already exist");
    }
    const created = await settingsRepository.create(input);
    return formatSettings(created);
  },

  async update(input: UpdateSettingsInput) {
    const existing = await settingsRepository.findSingleton();
    if (!existing) {
      throw new NotFoundError("Settings not initialized");
    }
    const updated = await settingsRepository.update(existing.id, input);
    return formatSettings(updated);
  },

  async reset() {
    const existing = await settingsRepository.findSingleton();
    if (!existing) {
      await settingsRepository.create({
        cuttingDate: DEFAULT_SETTINGS.cuttingDate,
        dueDuration: DEFAULT_SETTINGS.dueDuration,
        collectDate: DEFAULT_SETTINGS.collectDate,
      });
      return {};
    }

    await settingsRepository.update(existing.id, {
      cuttingDate: DEFAULT_SETTINGS.cuttingDate,
      dueDuration: DEFAULT_SETTINGS.dueDuration,
      collectDate: DEFAULT_SETTINGS.collectDate,
    });
    return {};
  },
};
