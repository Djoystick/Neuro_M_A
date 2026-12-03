// Резолвер моделей: слот способностей -> первая «живая» модель.
// Health-check понижает упавшие модели; hot-reload по mtime файла.
import { existsSync, readFileSync, statSync } from "node:fs";
import { parse } from "yaml";
import type { ModelEntry, ModelsConfig } from "../types.ts";

const DOWN_MS = 60_000; // сколько держим модель в «down» после сбоя
const HEALTH_TIMEOUT_MS = 4000;
const PING_TIMEOUT_MS = 8000; // 1 токен на «ok»; 4с было мало: первый токен топ-моделей часто идёт 5-7с — пинг давал ложные «мёртвые»
const PROBE_TTL_MS = 20_000; // переиспользуем результат опроса в рамках слота

const probeCache = new Map<string, { at: number; alive: Set<string> }>();

let cache: { mtimeMs: number; cfg: ModelsConfig } | null = null;

export function interpolate(raw: string): string {
  return raw
    .replace(/\$\{([A-Z0-9_]+):([^}]*)\}/g, (_m, name: string, dflt: string) => {
      const v = process.env[name];
      return v === undefined || v === "" ? dflt : v;
    })
    .replace(/\$\{([A-Z0-9_]+)\}/g, (_m, name: string) => process.env[name] ?? "");
}

export function loadModels(path = "config/models.yaml"): ModelsConfig {
  if (!existsSync(path)) throw new Error(`Не найден ${path}`);
  const st = statSync(path);
  if (!cache || cache.mtimeMs !== st.mtimeMs) {
    const raw = readFileSync(path, "utf8");
    const parsed = parse(raw) as { slots?: Record<string, unknown[]> };
    const slots: Record<string, ModelEntry[]> = {};
    for (const [slot, list] of Object.entries(parsed.slots ?? {})) {
      slots[slot] = (list as Array<Record<string, unknown>>).map((e) => ({
        model: interpolate(String(e.model ?? "")),
        base_url: interpolate(String(e.base_url ?? "")).replace(/\/+$/, ""),
        api_key_env: e.api_key_env ? String(e.api_key_env) : undefined,
        provider: e.provider ? String(e.provider) : undefined,
        priority: Number(e.priority ?? 100),
        max_cost_per_1k:
          e.max_cost_per_1k != null ? Number(e.max_cost_per_1k) : undefined,
      }));
    }
    cache = { mtimeMs: st.mtimeMs, cfg: { slots } };
  }
  return cache.cfg;
}

export function sortedEntries(cfg: ModelsConfig, slot: string): ModelEntry[] {
  return [...(cfg.slots[slot] ?? [])].sort((a, b) => a.priority - b.priority);
}

export function apiKeyFor(entry: ModelEntry): string | undefined {
  return entry.api_key_env ? process.env[entry.api_key_env] : undefined;
}

export async function isHealthy(entry: ModelEntry): Promise<boolean> {
  const now = Date.now();
  if (entry.downUntil && entry.downUntil > now) return false;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    const key = apiKeyFor(entry);
    const res = await fetch(`${entry.base_url}/models`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    entry.down = !res.ok;
  } catch {
    entry.down = true;
  }
  if (entry.down) entry.downUntil = Date.now() + DOWN_MS;
  return !entry.down;
}

/** Быстрый пинг: 1 токен. 503/429/таймаут = недоступна, 200 = жива. */
export async function pingEntry(entry: ModelEntry): Promise<boolean> {
  const key = apiKeyFor(entry);
  if (!key) return false;
  try {
    const res = await fetch(`${entry.base_url}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: entry.model, messages: [{ role: "user", content: "ok" }], max_tokens: 1 }),
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const entryKey = (e: ModelEntry) => `${e.base_url}|${e.model}`;

/**
 * Рейтинг-опрос: параллельно пингуем все модели слота. Пинг — ПОДСКАЗКА,
 * а не ворота: возвращаем ВСЕ модели — сначала живые по рейтингу качества,
 * затем не ответившие на пинг (тоже по рейтингу) как резерв для ретрая
 * в chat(). Раньше «пинг-мёртвые» отрезались полностью, и падение единственной
 * «живой» модели на реальном вызове давало ложный «LLM недоступен».
 * Кэш 20с на слот, ключ живости — канал+модель (не только имя).
 */
export async function probeRanked(slot: string): Promise<ModelEntry[]> {
  const cfg = loadModels();
  const list = sortedEntries(cfg, slot);
  if (list.length === 0) return [];

  const byRating = (a: ModelEntry, b: ModelEntry) => a.priority - b.priority;
  const cached = probeCache.get(slot);
  if (cached && Date.now() - cached.at < PROBE_TTL_MS && cached.alive.size > 0) {
    const aliveFirst = list.filter((e) => cached.alive.has(entryKey(e))).sort(byRating);
    const rest = list.filter((e) => !cached.alive.has(entryKey(e))).sort(byRating);
    return [...aliveFirst, ...rest];
  }

  const results = await Promise.all(list.map(async (e) => ({ e, alive: await pingEntry(e) })));
  const alive = new Set(results.filter((r) => r.alive).map((r) => entryKey(r.e)));
  probeCache.set(slot, { at: Date.now(), alive });

  const aliveFirst = list.filter((e) => alive.has(entryKey(e))).sort(byRating);
  const rest = list.filter((e) => !alive.has(entryKey(e))).sort(byRating);
  return [...aliveFirst, ...rest];
}

/** Первая живая модель слота; если все лежат — первая из списка (попытка не пытка). */
export async function resolveModel(slot: string): Promise<ModelEntry | null> {
  const ranked = await probeRanked(slot);
  return ranked[0] ?? null;
}
