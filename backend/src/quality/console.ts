// Пульт качества: запуск прогона из админки, чтение последнего отчёта, применение рейтинга.
// Прогон идёт отдельным процессом (как в cron): изолированная БД, свой лог, сервис не блокируется.
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { loadModels, sortedEntries } from "../models/resolver.ts";
import { loadRanking, orderFromSummary, saveRanking, type Ranking } from "../models/ranking.ts";
import { hostOf } from "../models/overlay.ts";

export interface QualityCell {
  model: string;
  task: string;
  total: number;
  seconds: number;
  chars: number;
  error?: string;
}
export interface QualityRun {
  label: string;
  date: string;
  judgeModel?: string;
  tasks: string[];
  summary: Array<{ model: string; score: number; solved: number; of: number; avgSeconds: number; judge?: number }>;
  cells: QualityCell[];
}
export interface QualityState {
  running: null | { label: string; startedAt: number; done: number; total: number; current: string | null };
  latest: null | { label: string; date: string; models: number; tasks: number };
}

// Каталог отчётов прогонов: в тестах подменяется, чтобы не трогать настоящие файлы.
const TESTS = process.env.QUALITY_DIR ?? "../testing";
const STATE = `${TESTS}/qbench-running.json`;

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function runFiles(): string[] {
  if (!existsSync(TESTS)) return [];
  return readdirSync(TESTS)
    .filter((f) => /^qbench-.+\.json$/.test(f))
    .map((f) => `${TESTS}/${f}`)
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
}

/** Последний прогон по времени файла; метка из имени, чтобы не зависеть от содержимого. */
export function latestRun(): QualityRun | null {
  const files = runFiles();
  const path = files[files.length - 1];
  if (!path) return null;
  const raw = readJson<QualityRun>(path);
  if (!raw || !Array.isArray(raw.cells)) return null;
  return { ...raw, label: raw.label ?? path.split("qbench-")[1]?.replace(/\.json$/, "") ?? "run" };
}

/** Прогон считается идущим, пока жив его pid: файл-замок может остаться после падения. */
export function runState(now = Date.now): QualityState {
  const latest = latestRun();
  const lock = readJson<{ label: string; startedAt: number; pid: number }>(STATE);
  let running: QualityState["running"] = null;
  if (lock) {
    let alive = false;
    try {
      process.kill(lock.pid, 0);
      alive = true;
    } catch {
      alive = false;
    }
    if (alive) {
      const progress = readJson<{ done?: number; total?: number; current?: string | null }>(`${TESTS}/qbench-${lock.label}.progress.json`);
      running = { label: lock.label, startedAt: lock.startedAt, done: progress?.done ?? 0, total: progress?.total ?? 0, current: progress?.current ?? null };
    }
    else {
      try {
        unlinkSync(STATE);
      } catch {
        /* замок уже снят */
      }
    }
  }
  return {
    running,
    latest: latest ? { label: latest.label, date: latest.date, models: latest.summary?.length ?? 0, tasks: latest.tasks?.length ?? 0 } : null,
  };
}

/** Остановка идущего прогона: сигнал процессу и снятие замка. */
export function stopRun(): { ok: boolean; label?: string; reason?: string } {
  const lock = readJson<{ label: string; pid: number }>(STATE);
  if (!lock) return { ok: false, reason: "прогон не идёт" };
  try {
    process.kill(-lock.pid, "SIGTERM");
  } catch {
    try { process.kill(lock.pid, "SIGTERM"); } catch { /* процесс уже завершился */ }
  }
  try { unlinkSync(STATE); } catch { /* замок уже снят */ }
  try { unlinkSync(`${TESTS}/qbench-${lock.label}.progress.json`); } catch { /* нет файла */ }
  return { ok: true, label: lock.label };
}

/** Запуск прогона: одна живая модель на канал (как в реестре), метка — из времени. */
export function startRun(opts: { models?: string[]; now?: () => number; cwd?: string; unbounded?: boolean } = {}): { ok: false; reason: string } | { ok: true; label: string } {
  const state = runState();
  if (state.running) return { ok: false, reason: `прогон «${state.running.label}» уже идёт` };
  const now = opts.now ?? Date.now;
  const label = `panel-${new Date(now()).toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const models = opts.models?.length ? opts.models : onekeyPerModel();
  if (!models.length) return { ok: false, reason: "в реестре нет живых моделей" };
  mkdirSync(TESTS, { recursive: true });
  mkdirSync("data", { recursive: true });
  const log = `data/qbench-${label}.log`;
  try { unlinkSync(`${TESTS}/qbench-${label}.progress.json`); } catch { /* прошлый прогресс */ }
  const fd = openSync(log, "a");
  try {
    const args = ["--env-file=.env", "src/cli/qbench.ts", label, ...models];
    if (opts.unbounded) args.push("--unbounded");
    const child = spawn(process.execPath, args, {
      cwd: opts.cwd ?? process.cwd(),
      env: { ...process.env, APP_DB_PATH: `data/qbench-${label}.db`, QUALITY_DIR: TESTS },
      detached: true,
      stdio: ["ignore", fd, fd],
    });
    child.unref();
    writeFileSync(STATE, JSON.stringify({ label, startedAt: now(), pid: child.pid }), "utf8");
    return { ok: true, label };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

/** Один и тот же id не дублируется, даже если он есть на двух хостах. */
export function onekeyPerModel(): string[] {
  const cfg = loadModels();
  const out: string[] = [];
  for (const slot of Object.keys(cfg.slots)) {
    for (const e of sortedEntries(cfg, slot)) {
      const host = hostOf(e.base_url);
      const key = `${e.model}@${host}`;
      if (!out.includes(key)) out.push(key);
    }
  }
  return out;
}

/** Применение рейтинга из прогона (вручную из пульта) — с записью в историю для отката. */
export function applyRun(label: string, now = Date.now): { ok: false; reason: string } | { ok: true; order: Record<string, string[]>; changed: string[] } {
  const cfg = loadModels();
  const path = `${TESTS}/qbench-${label}.json`;
  const run = readJson<QualityRun>(path);
  if (!run) return { ok: false, reason: `прогон «${label}» не найден` };
  if ((run.summary ?? []).filter((s) => s.score > 0).length < 2) return { ok: false, reason: "в прогоне меньше двух моделей с баллом" };
  const slots: Record<string, ReturnType<typeof sortedEntries>> = {};
  for (const slot of Object.keys(cfg.slots)) slots[slot] = sortedEntries(cfg, slot);
  const order = orderFromSummary(run.summary, slots);
  const prev = loadRanking();
  const changed = prev ? Object.keys(order).filter((s) => JSON.stringify(prev.order[s] ?? []) !== JSON.stringify(order[s])) : Object.keys(order);
  const ranking: Ranking = {
    generatedAt: new Date(now()).toISOString(),
    source: path,
    order,
    history: [...(prev?.history ?? []).slice(-9), ...(prev ? [{ at: prev.generatedAt, source: prev.source, order: prev.order }] : [])],
  };
  saveRanking(ranking);
  return { ok: true, order, changed };
}
