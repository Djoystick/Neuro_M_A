// Резолвер моделей: слот способностей -> первая «живая» модель.
// Health-check понижает упавшие модели; hot-reload по mtime файла.
import { parse } from "yaml";
import { cachedParse } from "../file-cache.ts";
import type { ModelEntry, ModelsConfig } from "../types.ts";
import { isBlocked, orderByHealth } from "./health.ts";
import { applyRanking, loadRanking } from "./ranking.ts";
import { loadOverlay, mergeSlot } from "./overlay.ts";

const DOWN_MS = 60_000; // сколько держим модель в «down» после сбоя
const HEALTH_TIMEOUT_MS = 4000;
const PING_TIMEOUT_MS = 10000; // проверка живости — через GET /models (0.2 с), а не генерацию: positionapi отвечает на 1 токен за ~70 с, пинг генерацией даёт ложные «мёртвые»
const PROBE_TTL_MS = 120_000; // переиспользуем результат опроса в рамках слота; 20 с было мало для цепочки /goal: каждый шаг заново пинговал все модели

const probeCache = new Map<string, { at: number; alive: Set<string> }>();

export function interpolate(raw: string): string {
  return raw
    .replace(/\$\{([A-Z0-9_]+):([^}]*)\}/g, (_m, name: string, dflt: string) => {
      const v = process.env[name];
      return v === undefined || v === "" ? dflt : v;
    })
    .replace(/\$\{([A-Z0-9_]+)\}/g, (_m, name: string) => process.env[name] ?? "");
}

export function loadModels(path = "config/models.yaml"): ModelsConfig {
  return cachedParse(path, (raw) => {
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
        no_thinking: e.no_thinking === true,
        max_prompt_chars:
          e.max_prompt_chars != null ? Number(e.max_prompt_chars) : undefined,
      }));
    }
    // Модели, добавленные из админки: оверлей поверх базового реестра.
    const overlay = loadOverlay();
    for (const [slot, list] of Object.entries(overlay.slots ?? {})) {
      slots[slot] = mergeSlot(slots[slot] ?? [], list);
    }
    return { slots };
  });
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

/** Быстрый пинг: GET /models + модель в списке разрешённых. Канал живой — 200 за 0.2 с, генерация на 1 токен висит ~70 с и для health не годится. */
export async function pingEntry(entry: ModelEntry): Promise<boolean> {
  const key = apiKeyFor(entry);
  if (!key) return false;
  // Модель на паузе не пингуем: пауза кончилась — пинг снова разрешён, это и есть проба на оживление.
  if (isBlocked(entryKey(entry))) return false;
  try {
    const res = await fetch(`${entry.base_url}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const j = await res.json() as { data?: Array<{ id?: string }> };
    return (j.data ?? []).some((d) => d.id === entry.model);
  } catch {
    return false;
  }
}

export const entryKey = (e: ModelEntry) => `${e.base_url}|${e.model}`;

/**
 * Порядок моделей слота. Пинг живости — ПОДСКАЗКА, а не ворота, и теперь он не блокирует вызов:
 * опрос идёт в фоне, а задача сразу получает порядок по качеству и известным паузам.
 * Почему: /models у NEXUS отвечает 10–15 с, и ожидание опроса добавляло эти секунды
 * к каждому первому вызову слота. Ошибку живой модели всё равно поймает chat() и переключит
 * на следующую — рейтинг-опрос нужен только чтобы заранее поднять живые выше мёртвых.
 */
export async function probeRanked(slot: string): Promise<ModelEntry[]> {
  const cfg = loadModels();
  const list = sortedEntries(cfg, slot);
  if (list.length === 0) return [];
  const prio = (e: ModelEntry) => e.priority;
  // Рейтинг из прогона качества (если есть) важнее статического priority в реестре.
  const ranked = applyRanking(list, slot, loadRanking(), entryKey, prio);
  const rankIndex = new Map(ranked.map((e, i) => [entryKey(e), i]));
  const byRank = (e: ModelEntry) => rankIndex.get(entryKey(e)) ?? Number.MAX_SAFE_INTEGER;
  // Принудительная модель (стенд качества, отладка): только она, без опроса и переключений.
  const forced = process.env.LLM_FORCE_MODEL;
  if (forced) {
    // Формат «id@host»: одинаковый id есть у двух каналов, и принудительно нужен конкретный.
    const [id, host] = forced.split("@");
    const hostMatch = (e: ModelEntry) => !host || (host === "nexus" ? e.base_url.includes("nexus") : e.base_url.includes("reformboss"));
    const exact = ranked.filter((e) => e.model === id && hostMatch(e));
    if (exact.length) return exact;
    const loose = ranked.filter((e) => e.model.includes(id) && hostMatch(e));
    if (loose.length) return loose;
  }
  // Один канал: пинговать нечего — порядок по качеству с учётом пауз.
  if (new Set(list.map((e) => e.base_url)).size === 1) {
    return orderByHealth(ranked, entryKey, byRank);
  }

  const cached = probeCache.get(slot);
  if (!cached || Date.now() - cached.at > PROBE_TTL_MS) void refreshProbe(slot, list);
  const aliveKnown = cached && Date.now() - cached.at < PROBE_TTL_MS ? cached.alive : null;
  if (!aliveKnown || aliveKnown.size === 0) return orderByHealth(ranked, entryKey, byRank);

  const aliveFirst = ranked.filter((e) => aliveKnown.has(entryKey(e)));
  const rest = ranked.filter((e) => !aliveKnown.has(entryKey(e)));
  // Внутри обеих групп модели на паузе уходят в конец: их пробуем, только когда живые исчерпаны.
  return [...orderByHealth(aliveFirst, entryKey, byRank), ...orderByHealth(rest, entryKey, byRank)];
}

const refreshing = new Set<string>();

/** Фоновый опрос живости: не задерживает задачу, ошибки глотает. */
function refreshProbe(slot: string, list: ModelEntry[]): void {
  if (refreshing.has(slot)) return;
  refreshing.add(slot);
  void Promise.all(list.map(async (e) => ({ key: entryKey(e), alive: await pingEntry(e) })))
    .then((results) => {
      probeCache.set(slot, { at: Date.now(), alive: new Set(results.filter((r) => r.alive).map((r) => r.key)) });
    })
    .catch(() => undefined)
    .finally(() => refreshing.delete(slot));
}
