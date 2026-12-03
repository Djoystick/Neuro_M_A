import { existsSync, readFileSync, statSync } from "node:fs";
import type { ArmyConfig, EmployeesConfig } from "./types.ts";

let armyCache: { mtimeMs: number; cfg: ArmyConfig } | null = null;
let employeesCache: { mtimeMs: number; cfg: EmployeesConfig } | null = null;

function statOrNull(path: string): { mtimeMs: number } | null {
  try {
    if (!existsSync(path)) return null;
    return statSync(path);
  } catch {
    return null;
  }
}

export function loadArmy(path = "config/bots.json"): ArmyConfig {
  const st = statOrNull(path);
  if (!st) throw new Error(`Не найден ${path}`);
  if (!armyCache || armyCache.mtimeMs !== st.mtimeMs) {
    const cfg = JSON.parse(readFileSync(path, "utf8")) as ArmyConfig;
    // GROUP_ID из .env имеет приоритет над файлом
    if (process.env.GROUP_ID) cfg.group_id = Number(process.env.GROUP_ID);
    armyCache = { mtimeMs: st.mtimeMs, cfg };
  }
  return armyCache.cfg;
}

export function loadEmployees(path = "config/employees.json"): EmployeesConfig {
  const st = statOrNull(path);
  if (!st) throw new Error(`Не найден ${path}`);
  if (!employeesCache || employeesCache.mtimeMs !== st.mtimeMs) {
    const cfg = JSON.parse(readFileSync(path, "utf8")) as EmployeesConfig;
    employeesCache = { mtimeMs: st.mtimeMs, cfg };
  }
  return employeesCache.cfg;
}
