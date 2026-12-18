// Проверка моделей: два уровня вместо «да/нет».
// L1 — доступность: 3 попытки (0/2/5 с), шесть статусов. Вердикт «жива» = 2 успеха из 3:
// одиночный 429 от шлюза («все каналы под лимитом») больше не выглядит мёртвой моделью.
// L2 — пригодность: строгий JSON + длинный системный промпт + выключенный thinking.
// Именно эти три вещи ломали слоты (1017 возвращал пустой content, длинный бриф обрезался).
import { getDb } from "../db.ts";
import { loadProviders } from "../providers.ts";
import { loadModels, sortedEntries } from "./resolver.ts";
import { hostOf } from "./overlay.ts";
import { applyCheckStatus } from "./health.ts";

export type CheckStatus =
  | "ok" | "limit" | "slow" | "no_answer" | "denied" | "no_key"
  | "no_json" | "truncated" | "thinking_leak";

export interface CheckRow {
  model: string;
  host: string;
  level: "L1" | "L2";
  status: CheckStatus;
  ms: number;
  detail: string | null;
  checked_at: number;
}

export interface Target { model: string; host: string; base_url: string; key_env: string }

/** Модели пула: только те, кого реально зовут слоты, по одному разу на model@host. */
export function poolTargets(): Target[] {
  const providers = loadProviders().filter((p) => p.enabled);
  const cfg = loadModels();
  const seen = new Set<string>();
  const out: Target[] = [];
  for (const slot of Object.keys(cfg.slots)) {
    for (const e of sortedEntries(cfg, slot)) {
      const host = hostOf(e.base_url);
      const key = `${e.model}@${host}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const p = providers.find((x) => hostOf(x.base_url) === host);
      out.push({ model: e.model, host, base_url: e.base_url, key_env: e.api_key_env ?? p?.key_env ?? "" });
    }
  }
  return out;
}

/** Статус по ответу/ошибке. Порядок важен: «каналы под лимитом» — это limit, а не смерть. */
export function classify(message: string, emptyWithReasoning = false): CheckStatus {
  const m = message.toLowerCase();
  if (emptyWithReasoning) return "thinking_leak";
  if (/429|rate limit|too many requests|каналы под лимитом|повтор.*через/.test(m)) return "limit";
  if (/401|403|unauthorized|forbidden|invalid api key|ключ отключ/i.test(m)) return "denied";
  if (/таймаут|timeout|aborted|etimedout|econnreset/.test(m)) return "slow";
  return "no_answer";
}

async function attempt(t: Target, timeoutMs: number, probe: "ping" | "json"): Promise<{ status: CheckStatus; ms: number; detail: string | null }> {
  const key = t.key_env ? process.env[t.key_env] : "";
  if (!key) return { status: "no_key", ms: 0, detail: `нет ${t.key_env || "ключа"}` };
  const t0 = Date.now();
  const system = probe === "json"
    // Длинный системный промпт: 4 000 знаков — проверка, что канал не режет контекст.
    ? ("Ты — редактор. Отвечай ТОЛЬКО валидным JSON без markdown. " + "Правила: не выдумывай цифры, не добавляй пояснений, ключи ровно те, что просят. ".repeat(40))
    : "Отвечай одним словом: ок";
  const body: Record<string, unknown> = {
    model: t.model,
    messages: [{ role: "system", content: system }, { role: "user", content: probe === "json" ? 'Верни JSON: {"ok":true,"slug":"test"}' : "ок" }],
    max_tokens: probe === "json" ? 120 : 16,
    temperature: 0,
  };
  try {
    const r = await fetch(`${t.base_url}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ms = Date.now() - t0;
    if (!r.ok) return { status: classify(`HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 200)}`), ms, detail: `HTTP ${r.status}` };
    const d = (await r.json()) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string; reasoning_content?: string } }>;
    };
    const content = d.choices?.[0]?.message?.content?.trim() ?? "";
    const reasoning = d.choices?.[0]?.message?.reasoning_content?.length ?? 0;
    if (!content) {
      // Пустой content при наличии reasoning — не смерть: бюджет ушёл на «раздумья».
      return { status: reasoning > 0 ? "thinking_leak" : "no_answer", ms, detail: reasoning > 0 ? `reasoning ${reasoning} симв., content пуст` : "пустой ответ" };
    }
    if (probe === "json") {
      const m = content.match(/\{[\s\S]*\}/);
      if (!m) return { status: "no_json", ms, detail: content.slice(0, 80) };
      try { JSON.parse(m[0]); } catch { return { status: "no_json", ms, detail: "JSON не разбирается" }; }
    }
    if (d.choices?.[0]?.finish_reason === "length") return { status: "truncated", ms, detail: "ответ обрезан по лимиту" };
    return { status: "ok", ms, detail: null };
  } catch (e) {
    const aborted = (e as Error).name === "AbortError" || /aborted/i.test((e as Error).message);
    return { status: aborted ? "slow" : "no_answer", ms: Date.now() - t0, detail: aborted ? `таймаут ${Math.round(timeoutMs / 1000)} с` : (e as Error).message.slice(0, 120) };
  }
}

/** L1: три попытки на модель, вердикт «жива» = 2 успеха. Параллелизм — по каналам. */
export async function checkAvailability(targets: Target[], opts: { timeoutMs?: number; concurrency?: number; now?: () => number; onProgress?: (done: number, total: number) => void } = {}): Promise<CheckRow[]> {
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const concurrency = Math.max(1, opts.concurrency ?? 3);
  const now = opts.now ?? Date.now;
  const out: CheckRow[] = new Array(targets.length);
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const i = next++;
      const t = targets[i];
      const attempts: Array<{ status: CheckStatus; ms: number; detail: string | null }> = [];
      for (const delay of [0, 2_000, 5_000]) {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        const a = await attempt(t, timeoutMs, "ping");
        attempts.push(a);
        // Две удачи — дальше не тратим ни время, ни лимит провайдера.
        if (attempts.filter((x) => x.status === "ok").length >= 2) break;
        // Ключ сломан: повторять бессмысленно.
        if (a.status === "denied" || a.status === "no_key") break;
      }
      const okCount = attempts.filter((x) => x.status === "ok").length;
      const last = attempts[attempts.length - 1];
      const status: CheckStatus = okCount >= 2 ? "ok" : last.status === "ok" ? (last.ms > timeoutMs * 0.6 ? "slow" : "ok") : last.status;
      const best = attempts.find((x) => x.status === "ok") ?? last;
      out[i] = {
        model: t.model, host: t.host, level: "L1", status,
        ms: best.ms, detail: status === "ok" ? null : last.detail,
        checked_at: now(),
      };
      opts.onProgress?.(out.filter(Boolean).length, targets.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
  return out;
}

/** L2: пригодность — JSON, длинный промпт, thinking. Одна попытка: это не живость, а свойства. */
export async function checkCapability(targets: Target[], opts: { timeoutMs?: number; concurrency?: number; now?: () => number; onProgress?: (done: number, total: number) => void } = {}): Promise<CheckRow[]> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const now = opts.now ?? Date.now;
  const out: CheckRow[] = new Array(targets.length);
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const i = next++;
      const t = targets[i];
      const a = await attempt(t, timeoutMs, "json");
      out[i] = { model: t.model, host: t.host, level: "L2", status: a.status, ms: a.ms, detail: a.detail, checked_at: now() };
      opts.onProgress?.(out.filter(Boolean).length, targets.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 2, targets.length) }, () => worker()));
  return out;
}

function ensureTables(): void {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS model_health (
    model TEXT NOT NULL, host TEXT NOT NULL, level TEXT NOT NULL,
    status TEXT NOT NULL, ms INTEGER NOT NULL DEFAULT 0, detail TEXT, checked_at INTEGER NOT NULL,
    PRIMARY KEY (model, host, level)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS model_health_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    model TEXT NOT NULL, host TEXT NOT NULL, level TEXT NOT NULL,
    status TEXT NOT NULL, ms INTEGER NOT NULL DEFAULT 0, detail TEXT, checked_at INTEGER NOT NULL
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_model_health_log ON model_health_log (model, host, checked_at)");
}

/** Записать результат: последнее состояние (upsert) + строка истории. */
export function saveChecks(rows: CheckRow[]): void {
  if (!rows.length) return;
  ensureTables();
  const db = getDb();
  const up = db.prepare(`INSERT INTO model_health (model, host, level, status, ms, detail, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(model, host, level) DO UPDATE SET status=excluded.status, ms=excluded.ms, detail=excluded.detail, checked_at=excluded.checked_at`);
  const log = db.prepare(`INSERT INTO model_health_log (model, host, level, status, ms, detail, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const baseUrlByHost = new Map(loadProviders().map((p) => [hostOf(p.base_url), p.base_url.replace(/\/+$/, "")]));
  for (const r of rows) {
    up.run(r.model, r.host, r.level, r.status, r.ms, r.detail, r.checked_at);
    log.run(r.model, r.host, r.level, r.status, r.ms, r.detail, r.checked_at);
    if (r.level === "L1") {
      const base = baseUrlByHost.get(r.host);
      if (base) applyCheckStatus(`${base}|${r.model}`, r.status === "ok" || r.status === "limit" || r.status === "slow", r.checked_at);
    }
  }
}

export interface HealthView extends CheckRow { history: Array<{ status: CheckStatus; ms: number; checked_at: number }> }

/** Последнее состояние по каждой модели; история — последние 5 проверок (для «почему»). */
export function readHealth(level: "L1" | "L2" = "L1"): HealthView[] {
  ensureTables();
  const db = getDb();
  const rows = db.prepare("SELECT model, host, level, status, ms, detail, checked_at FROM model_health WHERE level = ? ORDER BY model").all(level) as CheckRow[];
  return rows.map((r) => {
    const history = db.prepare("SELECT status, ms, checked_at FROM model_health_log WHERE model = ? AND host = ? AND level = ? ORDER BY checked_at DESC LIMIT 5")
      .all(r.model, r.host, r.level) as Array<{ status: CheckStatus; ms: number; checked_at: number }>;
    return { ...r, history };
  });
}

/** Чистка истории: держим 7 дней, иначе таблица растёт на каждом получасовом прогоне. */
export function pruneHistory(days = 7, now = Date.now()): number {
  ensureTables();
  const r = getDb().prepare("DELETE FROM model_health_log WHERE checked_at < ?").run(now - days * 86_400_000);
  return Number(r.changes ?? 0);
}

// --- Фоновый прогон: админка запускает и опрашивает, запрос не живёт дольше HTTP ---
export interface JobState { level: "L1" | "L2"; startedAt: number; total: number; done: number; models: string[] }
let job: JobState | null = null;
// Очередь из одного: L2, пришедший во время L1, не теряется и не запускается параллельно.
let queued: { level: "L1" | "L2"; only?: string[]; targets?: Target[] } | null = null;

export function checkJob(): JobState | null {
  return job;
}

/**
 * Запуск проверки в фоне. Второй запуск поверх идущего игнорируется:
 * два параллельных прогона ловят 429 друг друга и портят оба результата.
 */
export function startCheckJob(level: "L1" | "L2", only?: string[], overrideTargets?: Target[]): JobState {
  if (job) { queued = { level, only, targets: overrideTargets }; return job; }
  const all = overrideTargets?.length ? overrideTargets : poolTargets();
  const targets = only?.length ? all.filter((t) => only.includes(`${t.model}@${t.host}`) || only.includes(t.model)) : all;
  job = { level, startedAt: Date.now(), total: targets.length, done: 0, models: targets.map((t) => `${t.model}@${t.host}`) };
  const onProgress = (done: number) => { if (job) job.done = done; };
  void (async () => {
    try {
      const rows = level === "L1"
        ? await checkAvailability(targets, { onProgress })
        : await checkCapability(targets, { onProgress });
      saveChecks(rows);
      pruneHistory();
      console.log(`[checks] ${level}: ${rows.filter((r) => r.status === "ok").length} из ${rows.length} — ok`);
    } catch (e) {
      console.error(`[checks] ${level}: ${(e as Error).message}`);
    } finally {
      job = null;
      if (queued) {
        const q = queued;
        queued = null;
        startCheckJob(q.level, q.only, q.targets);
      }
    }
  })();
  return job;
}

/** Тихий планировщик: L1 каждые 30 мин по пулу, L2 раз в 6 ч, чистка истории — раз в сутки. */
export function startModelChecks(opts: { l1Ms?: number; l2Ms?: number; pruneMs?: number } = {}): { stop: () => void; tick: () => Promise<void> } {
  const l1Ms = opts.l1Ms ?? 30 * 60_000;
  const l2Ms = opts.l2Ms ?? 6 * 60 * 60_000;
  let lastL2 = 0;
  let lastPrune = 0;
  const tick = async (): Promise<void> => {
    if (job) return; // идёт ручной прогон — не мешаем
    startCheckJob("L1");
    const now = Date.now();
    if (now - lastL2 >= l2Ms) {
      lastL2 = now;
      startCheckJob("L2");
    }
    if (now - lastPrune >= 24 * 60 * 60_000) {
      lastPrune = now;
      try { pruneHistory(); } catch { /* таблица появится при первом сохранении */ }
    }
  };
  const timer = setInterval(() => void tick(), l1Ms);
  timer.unref?.();
  // Первый прогон не сразу: рестарт сервиса не должен превращаться в залп запросов.
  const first = setTimeout(() => void tick(), 45_000);
  first.unref?.();
  return { stop: () => { clearInterval(timer); clearTimeout(first); }, tick };
}
