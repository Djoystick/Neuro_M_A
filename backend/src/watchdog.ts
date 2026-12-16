// Сторож каналов и моделей: раз в 30 минут проверяет /models у каждого канала,
// сверяет с config/models.yaml и сам правит имена, если модель переименовали
// (частая история у Reformboss: лишняя точка/тире в версии).
// Тревога уходит владельцу через скрытого админ-бота ТОЛЬКО при сбое: мёртвый канал
// или модель без замены. Здоровая проверка молчит, автозамены копятся для утренней сводки.
// Без сети и без LLM.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadProviders } from "./providers.ts";
import { loadModels } from "./models/resolver.ts";
import { invalidateCachedFile } from "./file-cache.ts";

export interface ChannelStatus {
  id: string;
  name: string;
  ok: boolean;
  status: string;
  ms: number;
  models: string[];
}

export interface WatchdogReport {
  channels: ChannelStatus[];
  registryModels: number;
  availableModels: number;
  applied: string[];
  missing: string[];
  text: string;
}

/** «deepseek-v4.1-flash-1214» → «deepseekv41flash1214»: точка, тире, подчёркивание не различаются. */
export function normalizeModelId(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Семейство — первое слово: deepseek/gpt/glm/kimi. Замену ищем только внутри него. */
export function familyOf(id: string): string {
  return id.toLowerCase().split(/[-_.\s]/)[0] ?? "";
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 4;
  const prev = new Array<number>(b.length + 1);
  const cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

/**
 * Замена выпавшей модели. Правила узкие, чтобы не подменить смысл:
 * то же семейство, расстояние ≤ 2 по нормализованному id, единственный кандидат.
 * Два кандидата — не угадываем, отдаём человеку («без замены»).
 */
export function pickReplacement(missing: string, available: string[]): string | null {
  const target = normalizeModelId(missing);
  if (!target) return null;
  const exact = available.filter((x) => normalizeModelId(x) === target);
  if (exact.length === 1) return exact[0];
  const family = familyOf(missing);
  const candidates = [...new Set(
    available.filter((x) => {
      if (familyOf(x) !== family) return false;
      const n = normalizeModelId(x);
      return n !== target && Math.abs(n.length - target.length) <= 6 && editDistance(n, target) <= 2;
    }),
  )];
  return candidates.length === 1 ? candidates[0] : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Правка YAML точечной заменой имени модели + бэкап. Возвращает применённые замены. */
export function applyModelRenames(path: string, renames: Map<string, string>, now = Date.now()): string[] {
  if (renames.size === 0) return [];
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    console.error(`[watchdog] не прочитать ${path}: ${(e as Error).message}`);
    return [];
  }
  let next = raw;
  const applied: string[] = [];
  for (const [from, to] of renames) {
    const re = new RegExp(`(?<![\\w.-])${escapeRe(from)}(?![\\w.-])`, "g");
    if (!re.test(next)) continue;
    next = next.replace(re, to);
    applied.push(`${from} → ${to}`);
  }
  if (applied.length === 0) return [];
  try {
    copyFileSync(path, `${path}.bak-${new Date(now).toISOString().replace(/[:.]/g, "-")}`);
    writeFileSync(path, next, "utf8");
    invalidateCachedFile(path);
    console.log(`[watchdog] реестр обновлён: ${applied.join("; ")}`);
  } catch (e) {
    console.error(`[watchdog] не записать ${path}: ${(e as Error).message}`);
    return [];
  }
  return applied;
}

const baseKey = (url: string) => url.replace(/\/+$/, "").toLowerCase();

/** Живой снимок каналов: GET /models, 12 с на канал. */
export async function snapshotChannels(): Promise<ChannelStatus[]> {
  const providers = loadProviders().filter((p) => p.enabled);
  return Promise.all(
    providers.map(async (p) => {
      const key = process.env[p.key_env];
      const base = { id: p.id, name: p.name, ok: false, ms: 0, models: [] as string[] };
      if (!key) return { ...base, status: `нет ключа (${p.key_env})` };
      const t0 = Date.now();
      try {
        const res = await fetch(`${p.base_url.replace(/\/+$/, "")}/models`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(12_000),
        });
        const ms = Date.now() - t0;
        if (!res.ok) return { ...base, ms, status: `HTTP ${res.status}` };
        const j = (await res.json()) as { data?: Array<{ id?: string }> };
        const models = (j.data ?? []).map((d) => String(d.id ?? "")).filter(Boolean);
        return { ...base, ok: true, ms, status: "OK", models };
      } catch (e) {
        const cause = (e as Error).cause as { code?: string } | undefined;
        return { ...base, ms: Date.now() - t0, status: `FAIL ${cause?.code ?? (e as Error).message}` };
      }
    }),
  );
}

export function formatWatchdogMessage(r: Omit<WatchdogReport, "text">): string {
  const lines: string[] = [];
  const allDown = r.channels.length > 0 && r.channels.every((c) => !c.ok);
  lines.push(allDown ? "🚨 Сторож: ВСЕ КАНАЛЫ НЕДОСТУПНЫ" : "🛰 Сторож моделей (раз в 30 мин)");
  for (const c of r.channels) {
    lines.push(`${c.ok ? "🟢" : "🔴"} ${c.id} — ${c.ok ? `${c.models.length} моделей · ${c.ms} мс` : c.status}`);
  }
  lines.push(`Реестр: ${r.availableModels} из ${r.registryModels} моделей доступны`);
  if (r.applied.length) lines.push(`🔧 Исправлено: ${r.applied.join("; ")}`);
  if (r.missing.length) lines.push(`⚠️ Без замены: ${[...new Set(r.missing)].join(", ")}`);
  return lines.join("\n");
}

/** Одна проверка: каналы → сверка реестра → автоправка → текст отчёта. */
export async function runWatchdog(modelPath = "config/models.yaml"): Promise<WatchdogReport> {
  const channels = await snapshotChannels();
  const providers = loadProviders();
  const availableByBase = new Map<string, string[]>();
  for (const c of channels) {
    if (!c.ok) continue;
    const prov = providers.find((p) => p.id === c.id);
    if (prov) availableByBase.set(baseKey(prov.base_url), c.models);
  }

  const cfg = loadModels(modelPath);
  const renames = new Map<string, string>();
  const missing = new Set<string>();
  const registrySet = new Set<string>();
  const availableSet = new Set<string>();

  for (const list of Object.values(cfg.slots)) {
    for (const entry of list) {
      const key = `${baseKey(entry.base_url)}|${entry.model}`;
      registrySet.add(key);
      const available = availableByBase.get(baseKey(entry.base_url));
      if (!available) continue;
      if (available.includes(entry.model)) {
        availableSet.add(key);
        continue;
      }
      const replacement = renames.get(entry.model) ?? pickReplacement(entry.model, available);
      if (replacement) {
        renames.set(entry.model, replacement);
        availableSet.add(key);
      } else {
        missing.add(entry.model);
      }
    }
  }

  const applied = applyModelRenames(modelPath, renames);
  const report = { channels, registryModels: registrySet.size, availableModels: availableSet.size, applied, missing: [...missing] };
  return { ...report, text: formatWatchdogMessage(report) };
}

/** Состояние тихого сторожа: подпись последней тревоги и автозамены за сутки. */
export interface WatchdogState {
  /** Подпись последней отправленной тревоги: тот же набор проблем не спамит. */
  signature?: string;
  /** Когда отправили тревогу (мс). */
  sentAt?: number;
  /** Автозамены за последние 24 ч — попадают строкой в утреннюю сводку. */
  fixes?: Array<{ at: number; text: string }>;
}

const DAY = 24 * 60 * 60 * 1000;
/** Об одной и той же проблеме напоминаем не чаще, чем раз в 6 часов. */
const REMIND_MS = 6 * 60 * 60 * 1000;

export function loadWatchdogState(path: string): WatchdogState {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as WatchdogState;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function saveWatchdogState(state: WatchdogState, path: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(state, null, 2), "utf8");
  } catch (e) {
    console.error(`[watchdog] не записать состояние: ${(e as Error).message}`);
  }
}

/** Текст тревоги: только то, что требует руки. Успешную проверку не описывает. */
export function formatWatchdogAlert(r: Omit<WatchdogReport, "text">): string {
  const down = r.channels.filter((c) => !c.ok);
  const noChannels = r.channels.length === 0;
  const allDown = !noChannels && down.length === r.channels.length;
  const missing = [...new Set(r.missing)];
  const lines = [noChannels ? "🚨 Сторож: нет включённых каналов" : allDown ? "🚨 Сторож: ВСЕ КАНАЛЫ НЕДОСТУПНЫ" : "⚠️ Сторож: модель выпала из пула"];
  for (const c of down) lines.push(`🔴 ${c.id} — ${c.status}`);
  if (missing.length) lines.push(`Без замены: ${missing.join(", ")}`);
  if (r.applied.length) lines.push(`🔧 Уже исправлено: ${r.applied.join("; ")}`);
  lines.push(`Доступно ${r.availableModels} из ${r.registryModels} моделей. Проверь config/models.yaml.`);
  return lines.join("\n");
}

export interface WatchdogDecision {
  send: boolean;
  text: string;
  signature: string;
}

/**
 * Отправлять ли тревогу. Молчит, когда всё живо, и не повторяет тот же набор проблем
 * чаще раза в remindMs. Сменился набор (новая поломка) — пишет сразу.
 */
export function watchdogDecision(
  r: Omit<WatchdogReport, "text">,
  prev: WatchdogState,
  now: number,
  remindMs = REMIND_MS,
): WatchdogDecision {
  const problems = [
    ...r.channels.filter((c) => !c.ok).map((c) => `${c.id}:${c.status}`),
    ...[...new Set(r.missing)].map((m) => `нет:${m}`),
  ];
  if (r.channels.length === 0) problems.push("нет включённых каналов");
  const signature = problems.join(" | ");
  if (!signature) return { send: false, text: "", signature: "" };
  const same = prev.signature === signature && typeof prev.sentAt === "number" && now - prev.sentAt < remindMs;
  if (same) return { send: false, text: "", signature };
  return { send: true, text: formatWatchdogAlert(r), signature };
}

export interface WatchdogOptions {
  token: string;
  ownerId: number;
  everyMs?: number;
  send?: (text: string) => Promise<void>;
  run?: () => Promise<WatchdogReport>;
  /** Файл состояния: подпись тревоги и автозамены для утренней сводки. */
  statePath?: string;
  /** Для тестов: подмена «сейчас». */
  now?: () => number;
  remindMs?: number;
}

async function telegramSend(token: string, chatId: number, text: string): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (!res.ok) throw new Error(`telegram ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

export function startWatchdog(opts: WatchdogOptions): { stop: () => void; tick: () => Promise<void> } {
  const everyMs = opts.everyMs ?? 30 * 60 * 1000;
  const run = opts.run ?? (() => runWatchdog());
  const send = opts.send ?? ((text: string) => telegramSend(opts.token, opts.ownerId, text));
  const statePath = opts.statePath ?? "data/watchdog-state.json";
  const now = opts.now ?? Date.now;
  const remindMs = opts.remindMs ?? REMIND_MS;

  let inflight: Promise<void> | null = null;
  const tick = (): Promise<void> => {
    if (inflight) return inflight;
    inflight = (async () => {
      const state = loadWatchdogState(statePath);
      try {
        const report = await run();
        const fixes = (state.fixes ?? []).filter((f) => now() - f.at < DAY);
        if (report.applied.length) fixes.push(...report.applied.map((text) => ({ at: now(), text })));
        state.fixes = fixes;
        const d = watchdogDecision(report, state, now(), remindMs);
        if (d.send) {
          await send(d.text);
          state.signature = d.signature;
          state.sentAt = now();
          console.log(`[watchdog] тревога: ${d.signature}`);
        } else {
          console.log(`[watchdog] тихо: ${d.signature || "все модели на месте"}`);
        }
        saveWatchdogState(state, statePath);
      } catch (err) {
        const e = err as Error;
        console.error(`[watchdog] ${e.message}`);
        const sig = `error:${e.message}`;
        const same = state.signature === sig && typeof state.sentAt === "number" && now() - state.sentAt < remindMs;
        if (!same) {
          await send(`⚠️ Сторож не смог проверить модели: ${e.message}`).catch(() => {});
          state.signature = sig;
          state.sentAt = now();
          saveWatchdogState(state, statePath);
        }
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  };

  const timer = setInterval(() => void tick(), everyMs);
  timer.unref?.();
  void tick();
  return { stop: () => clearInterval(timer), tick };
}
