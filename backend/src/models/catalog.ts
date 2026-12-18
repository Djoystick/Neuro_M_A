// Каталог моделей у провайдеров и ручная проверка доступности.
// Зачем: реестр (models.yaml) говорит, кого звать; каталог провайдера — кого вообще можно позвать.
// Админка показывает оба списка рядом, чтобы добавление новой модели не требовало SSH.
import { mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { loadProviders } from "../providers.ts";
import { loadModels } from "./resolver.ts";
import { hostOf, loadOverlay, saveOverlay } from "./overlay.ts";
export { hostOf };
import { invalidateCachedFile } from "../file-cache.ts";

export interface ProviderCatalog {
  id: string;
  name: string;
  base_url: string;
  enabled: boolean;
  has_key: boolean;
  ms: number;
  error?: string;
  models: string[];
}

export interface ProbeRow {
  model: string;
  host: string;
  base_url: string;
  key_env: string;
  in_pool: boolean;
  ok: boolean;
  ms: number;
  error?: string;
}

const CACHE_MS = 10 * 60_000;
let catalogCache: { at: number; rows: ProviderCatalog[] } | null = null;

/** Каталог `/v1/models` по каждому включённому каналу. Кэш 10 минут: каталог меняется редко. */
export async function providerCatalog(refresh = false, now = Date.now): Promise<ProviderCatalog[]> {
  if (!refresh && catalogCache && now() - catalogCache.at < CACHE_MS) return catalogCache.rows;
  const rows = await Promise.all(
    loadProviders().map(async (p): Promise<ProviderCatalog> => {
      const base = { id: p.id, name: p.name, base_url: p.base_url, enabled: p.enabled, has_key: !!process.env[p.key_env], ms: 0, models: [] as string[] };
      if (!p.enabled) return { ...base, error: "канал выключен" };
      const key = process.env[p.key_env];
      if (!key) return { ...base, error: `нет ключа (${p.key_env})` };
      const t0 = Date.now();
      try {
        const r = await fetch(`${p.base_url}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
        const ms = Date.now() - t0;
        if (!r.ok) return { ...base, ms, error: `HTTP ${r.status}` };
        const d = (await r.json()) as { data?: Array<{ id?: unknown }> };
        const models = (d.data ?? []).map((x) => String(x?.id ?? "")).filter(Boolean).sort();
        return { ...base, ms, models };
      } catch (e) {
        const cause = (e as Error).cause as { code?: string } | undefined;
        return { ...base, ms: Date.now() - t0, error: "FAIL " + (cause?.code ?? (e as Error).message) };
      }
    }),
  );
  catalogCache = { at: now(), rows };
  return rows;
}

/** Ключи `model@host` из реестра: так админка отличает «в пуле» от «только в каталоге». */
export function poolKeys(): Set<string> {
  const cfg = loadModels();
  const out = new Set<string>();
  for (const list of Object.values(cfg.slots)) {
    for (const e of list) out.add(`${e.model}@${hostOf(e.base_url)}`);
  }
  return out;
}

/** Строки каталога: каждая модель каждого канала + признак «уже в реестре». */
export async function catalogRows(refresh = false): Promise<ProbeRow[]> {
  const pool = poolKeys();
  const rows: ProbeRow[] = [];
  for (const p of await providerCatalog(refresh)) {
    if (!p.enabled || p.error) continue;
    for (const model of p.models) {
      const host = hostOf(p.base_url);
      rows.push({ model, host, base_url: p.base_url, key_env: loadProviders().find((x) => x.id === p.id)?.key_env ?? "", in_pool: pool.has(`${model}@${host}`), ok: false, ms: 0 });
    }
  }
  return rows;
}

/** Живая проверка: короткий запрос к модели. 4 параллельно, 20 с на ответ. */
export async function probeModels(rows: ProbeRow[], timeoutMs = 12_000, concurrency = 6): Promise<ProbeRow[]> {
  const out: ProbeRow[] = [...rows];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < out.length) {
      const i = next++;
      const row = out[i];
      const key = process.env[row.key_env];
      if (!key) {
        out[i] = { ...row, ok: false, error: `нет ключа (${row.key_env})` };
        continue;
      }
      const t0 = Date.now();
      try {
        const r = await fetch(`${row.base_url}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: "Ответь одним словом: ок" }], max_tokens: 12, temperature: 0 }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const ms = Date.now() - t0;
        if (!r.ok) {
          const text = await r.text().catch(() => "");
          out[i] = { ...row, ms, ok: false, error: `HTTP ${r.status}${text ? ": " + text.slice(0, 120) : ""}` };
          continue;
        }
        const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const content = d.choices?.[0]?.message?.content ?? "";
        out[i] = content.trim() ? { ...row, ms, ok: true } : { ...row, ms, ok: false, error: "пустой ответ" };
      } catch (e) {
        const cause = (e as Error).cause as { code?: string } | undefined;
        out[i] = { ...row, ms: Date.now() - t0, ok: false, error: "FAIL " + (cause?.code ?? (e as Error).message) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, out.length) }, () => worker()));
  return out;
}

/**
 * Добавляет модели в реестр поверх базового models.yaml (локальный оверлей).
 * Оверлей не перезаписывается деплоем: «добавил из админки» переживает выкладку.
 */
export function addToRegistry(items: Array<{ model: string; host: string }>, slots?: string[], path?: string): { added: string[]; skipped: string[] } {
  const cfg = loadModels();
  const providers = loadProviders();
  const overlay = loadOverlay(path);
  overlay.slots = overlay.slots ?? {};
  const targets = slots?.length ? slots.filter((s) => cfg.slots[s]) : Object.keys(cfg.slots);
  const added: string[] = [];
  const skipped: string[] = [];
  for (const it of items) {
    const provider = providers.find((p) => hostOf(p.base_url) === it.host);
    if (!provider) {
      skipped.push(`${it.model}@${it.host}: канал не найден`);
      continue;
    }
    const key = `${it.model}@${hostOf(provider.base_url)}`;
    let touched = false;
    for (const slot of targets) {
      const list = (overlay.slots[slot] = overlay.slots[slot] ?? []);
      if (list.some((e) => `${e.model}@${hostOf(e.base_url)}` === key)) continue;
      const prio = Math.max(0, ...(cfg.slots[slot] ?? []).map((e) => e.priority), ...list.map((e) => e.priority)) + 1;
      list.push({ model: it.model, base_url: provider.base_url, api_key_env: provider.key_env, priority: prio, max_prompt_chars: 24000 });
      touched = true;
    }
    if (touched) added.push(key);
    else skipped.push(`${key}: уже в реестре`);
  }
  if (added.length) {
    saveOverlay(overlay, path);
    invalidateCachedFile("config/models.yaml");
  }
  return { added, skipped };
}

// ── фоновая проверка: запуск и чтение результата ────────────────────────────
export interface ProbeState {
  running: null | { label: string; startedAt: number };
  result: null | { label: string; date: string; rows: Array<{ model: string; host: string; ok: boolean; ms: number; error: string | null }> };
}

const PROBE_DIR = process.env.PROBE_DIR ?? "../testing";
const PROBE_LOCK = `${PROBE_DIR}/probe-running.json`;

function readJsonFile<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Запуск проверки отдельным процессом: длинные ответы моделей не блокируют HTTP-запрос. */
export function startProbe(models: string[], now = Date.now, cwd = process.cwd()): { ok: false; reason: string } | { ok: true; label: string } {
  const state = probeState(now);
  if (state.running) return { ok: false, reason: `проверка «${state.running.label}» уже идёт` };
  if (!models.length) return { ok: false, reason: "не выбрано ни одной модели" };
  mkdirSync(PROBE_DIR, { recursive: true });
  const label = `p-${new Date(now()).toISOString().slice(5, 19).replace(/[-:T]/g, "")}`;
  const log = `${PROBE_DIR}/probe-${label}.log`;
  const fd = openSync(log, "a");
  try {
    const child = spawn(process.execPath, ["--env-file=.env", "src/cli/probe.ts", label, ...models], {
      cwd,
      env: { ...process.env, PROBE_DIR },
      detached: true,
      stdio: ["ignore", fd, fd],
    });
    child.unref();
    writeFileSync(PROBE_LOCK, JSON.stringify({ label, startedAt: now(), pid: child.pid }), "utf8");
    return { ok: true, label };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

/** Состояние проверки: живой pid = идёт, иначе читаем последний файл результата. */
export function probeState(now = Date.now, label?: string): ProbeState {
  const lock = readJsonFile<{ label: string; startedAt: number; pid: number }>(PROBE_LOCK);
  let running: ProbeState["running"] = null;
  if (lock) {
    let alive = false;
    try {
      process.kill(lock.pid, 0);
      alive = true;
    } catch {
      alive = false;
    }
    if (alive) running = { label: lock.label, startedAt: lock.startedAt };
    else {
      try {
        unlinkSync(PROBE_LOCK);
      } catch {
        /* замок уже снят */
      }
    }
  }
  const name = label ?? lock?.label;
  const file = name ? readJsonFile<ProbeState["result"] & object>(`${PROBE_DIR}/probe-${name}.json`) : null;
  return { running, result: file ?? null };
}
