import { MonthlyFuelPriceEntry, MonthlyFuelPriceMap } from '../types/fleet';

export function sanitizeMonthlyFuelPrices(raw: unknown): MonthlyFuelPriceMap {
  if (!raw || typeof raw !== 'object') return {};
  const out: MonthlyFuelPriceMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = key.trim();
    if (!cleanKey || !val || typeof val !== 'object') continue;
    const entry = val as Record<string, unknown>;
    const cleanEntry: MonthlyFuelPriceEntry = {};
    if (
      typeof entry.dieselPriceNetEur === 'number' &&
      Number.isFinite(entry.dieselPriceNetEur) &&
      entry.dieselPriceNetEur >= 0
    ) {
      cleanEntry.dieselPriceNetEur = Math.round(entry.dieselPriceNetEur * 1000) / 1000;
    }
    if (
      typeof entry.adBluePerKmEur === 'number' &&
      Number.isFinite(entry.adBluePerKmEur) &&
      entry.adBluePerKmEur >= 0
    ) {
      cleanEntry.adBluePerKmEur = Math.round(entry.adBluePerKmEur * 10000) / 10000;
    }
    if (
      cleanEntry.dieselPriceNetEur !== undefined ||
      cleanEntry.adBluePerKmEur !== undefined
    ) {
      out[cleanKey] = cleanEntry;
    }
  }
  return out;
}
