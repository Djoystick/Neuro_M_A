import { cachedParse } from "./file-cache.ts";
import type { ArmyConfig, EmployeesConfig } from "./types.ts";

export function loadArmy(path = "config/bots.json"): ArmyConfig {
  const cfg = cachedParse(path, (raw) => JSON.parse(raw) as ArmyConfig);
  // GROUP_ID из .env имеет приоритет над файлом
  if (process.env.GROUP_ID) cfg.group_id = Number(process.env.GROUP_ID);
  return cfg;
}

/** @deprecated Источник правды — STAFF_CATALOG в staff.ts. employees.json — legacy-справка, код его больше не читает. Оставлено для совместимости. */
export function loadEmployees(path = "config/employees.json"): EmployeesConfig {
  return cachedParse(path, (raw) => JSON.parse(raw) as EmployeesConfig);
}
