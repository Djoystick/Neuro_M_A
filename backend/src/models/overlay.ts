// Локальный оверлей реестра: модели, добавленные из админки.
// Базовый models.yaml — из репозитория; оверлей живёт только на сервере и не затирается деплоем
// (его исключает дебилд-архив), поэтому «добавил в пул» переживает выкладку.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parse, stringify } from "yaml";
import type { ModelEntry } from "../types.ts";

export const LOCAL_MODELS_PATH = "config/models.local.yaml";

export interface Overlay {
  slots?: Record<string, ModelEntry[]>;
}

export function hostOf(baseUrl: string): string {
  if (baseUrl.includes("nexus")) return "nexus";
  if (baseUrl.includes("reformboss")) return "iishko";
  if (baseUrl.includes("positionapi")) return "position";
  return "other";
}

export function loadOverlay(path = LOCAL_MODELS_PATH): Overlay {
  try {
    if (!existsSync(path)) return {};
    const raw = parse(readFileSync(path, "utf8")) as Overlay | null;
    return raw ?? {};
  } catch {
    return {};
  }
}

export function saveOverlay(overlay: Overlay, path = LOCAL_MODELS_PATH): void {
  writeFileSync(path, stringify(overlay));
}

/**
 * Слияние базового списка слота с оверлеем: запись оверлея с тем же ключом `model@host`
 * заменяет базовую (так можно менять приоритет из админки), новая — добавляется.
 */
export function mergeSlot(base: ModelEntry[], extra: ModelEntry[] | undefined): ModelEntry[] {
  if (!extra?.length) return base;
  const key = (e: ModelEntry) => `${e.model}@${hostOf(e.base_url)}`;
  const byKey = new Map(base.map((e) => [key(e), e]));
  for (const e of extra) byKey.set(key(e), e);
  return [...byKey.values()];
}
