// Журнал задач (0.12.7): один источник для воронки онбординга и прозрачности результата.
// Событие = наблюдаемый шаг (данные собраны, шаг выполнен, источник недоступен),
// а не рассуждение модели. Запись никогда не роняет пользовательскую задачу.
import { randomUUID } from "node:crypto";
import { getDb } from "./db.ts";

export type TaskEventStatus = "started" | "ok" | "failed" | "skipped";

export interface TaskEventInput {
  runId?: string;
  accountId?: number;
  userId?: number;
  chatId?: number;
  threadId?: number;
  taskType: string;
  event: string;
  step?: string;
  status?: TaskEventStatus;
  title?: string;
  summary?: string;
  sourceUrl?: string;
  meta?: Record<string, unknown>;
  durationMs?: number;
}

export interface TaskEventRow {
  id: number;
  run_id: string;
  account_id: number | null;
  user_id: number | null;
  chat_id: number | null;
  thread_id: number | null;
  task_type: string;
  event: string;
  step: string | null;
  status: string;
  title: string | null;
  summary: string | null;
  source_url: string | null;
  meta: Record<string, unknown>;
  duration_ms: number | null;
  created_at: number;
}

export function newRunId(): string {
  return randomUUID();
}

function safeSourceUrl(value?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    return url.toString().slice(0, 1000);
  } catch {
    return value.slice(0, 1000);
  }
}

/** Пишет событие и возвращает run_id. Ошибка журнала не должна ломать задачу. */
export function recordTaskEvent(input: TaskEventInput): string {
  const runId = input.runId ?? newRunId();
  try {
    getDb().prepare(
      `INSERT INTO task_events
         (run_id, account_id, user_id, chat_id, thread_id, task_type, event, step, status,
          title, summary, source_url, meta_json, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      runId,
      input.accountId ?? null,
      input.userId ?? null,
      input.chatId ?? null,
      input.threadId ?? null,
      input.taskType,
      input.event,
      input.step ?? null,
      input.status ?? "ok",
      input.title?.slice(0, 200) ?? null,
      input.summary?.slice(0, 1000) ?? null,
      safeSourceUrl(input.sourceUrl),
      JSON.stringify(input.meta ?? {}),
      input.durationMs ?? null,
      Date.now(),
    );
  } catch {
    // Журнал — наблюдаемость, а не часть результата: молча пропускаем сбой записи.
  }
  return runId;
}

/** Timeline одной задачи в порядке записи — для блока «Как получен результат» и пульта. */
export function listTaskEvents(runId: string): TaskEventRow[] {
  const rows = getDb().prepare(
    `SELECT id, run_id, account_id, user_id, chat_id, thread_id, task_type, event, step,
            status, title, summary, source_url, meta_json, duration_ms, created_at
       FROM task_events WHERE run_id = ? ORDER BY id ASC`,
  ).all(runId) as Array<Record<string, unknown>>;
  return rows.map((r) => {
    let meta: Record<string, unknown> = {};
    try { meta = JSON.parse(String(r.meta_json ?? "{}")) as Record<string, unknown>; } catch { meta = {}; }
    const { meta_json: _ignored, ...rest } = r;
    return { ...rest, meta } as unknown as TaskEventRow;
  });
}

export interface RecentTaskRun {
  run_id: string;
  task_type: string;
  title: string;
  status: "running" | "completed" | "delivered" | "failed";
  started_at: number;
  finished_at: number | null;
  duration_ms: number | null;
  sources: string[];
  steps: Array<{ step: string | null; title: string; status: string; summary: string | null; source_url: string | null; duration_ms: number | null }>;
}

/** Последние задачи аккаунта с timeline для пульта. Чужие run_id не отдаются. */
export function recentTaskRuns(accountId: number, limit = 5): RecentTaskRun[] {
  const runs = getDb().prepare(
    `SELECT run_id, MAX(created_at) AS last_at FROM task_events
      WHERE account_id = ? AND event IN ('task_started', 'task_completed', 'task_failed', 'task_delivered')
      GROUP BY run_id ORDER BY last_at DESC LIMIT ?`,
  ).all(accountId, Math.max(1, Math.min(20, limit))) as Array<{ run_id: string; last_at: number }>;
  return runs.map(({ run_id }) => {
    const events = listTaskEvents(run_id);
    const started = events.find((e) => e.event === "task_started");
    const completed = events.find((e) => e.event === "task_completed");
    const delivered = events.find((e) => e.event === "task_delivered");
    const failed = events.find((e) => e.event === "task_failed");
    const finalByStep = new Map<string, TaskEventRow>();
    for (const e of events) if (e.event === "task_step") finalByStep.set(e.step ?? e.title ?? String(e.id), e);
    const startedAt = started?.created_at ?? events[0]?.created_at ?? 0;
    const finishedAt = delivered?.created_at ?? completed?.created_at ?? failed?.created_at ?? null;
    return {
      run_id,
      task_type: started?.task_type ?? events[0]?.task_type ?? "task",
      title: started?.title ?? "Задача",
      status: failed ? "failed" : delivered ? "delivered" : completed ? "completed" : "running",
      started_at: startedAt,
      finished_at: finishedAt,
      duration_ms: completed?.duration_ms ?? (finishedAt ? finishedAt - startedAt : null),
      sources: [...new Set(events.map((e) => e.source_url).filter(Boolean) as string[])].slice(0, 5),
      steps: [...finalByStep.values()].map((e) => ({
        step: e.step,
        title: e.title ?? e.step ?? "Шаг",
        status: e.status,
        summary: e.summary,
        source_url: e.source_url,
        duration_ms: e.duration_ms,
      })),
    };
  });
}

export interface FunnelStats {
  sinceMs: number;
  events: Record<string, { count: number; accounts: number; users: number }>;
  accountsWithDeliveredTask: number;
  accountsWithSecondTask: number;
  medianMsToFirstDelivered: number | null;
}

/** Воронка: старт → enrich → подтверждение → задача → результат → вторая задача → trial. */
export function funnelStats(sinceMs = 0): FunnelStats {
  const db = getDb();
  const rows = db.prepare(
    `SELECT event, COUNT(*) AS count,
            COUNT(DISTINCT account_id) AS accounts,
            COUNT(DISTINCT user_id) AS users
       FROM task_events WHERE created_at >= ? GROUP BY event`,
  ).all(sinceMs) as Array<{ event: string; count: number; accounts: number; users: number }>;
  const events: FunnelStats["events"] = {};
  for (const r of rows) events[r.event] = { count: Number(r.count), accounts: Number(r.accounts), users: Number(r.users) };

  const delivered = db.prepare(
    `SELECT account_id, COUNT(*) AS n, MIN(created_at) AS first_delivered
       FROM task_events
      WHERE event = 'task_delivered' AND account_id IS NOT NULL AND created_at >= ?
      GROUP BY account_id`,
  ).all(sinceMs) as Array<{ account_id: number; n: number; first_delivered: number }>;

  const starts = db.prepare(
    `SELECT account_id, MIN(created_at) AS first_start
       FROM task_events
      WHERE event IN ('onboarding_start', 'task_started') AND account_id IS NOT NULL AND created_at >= ?
      GROUP BY account_id`,
  ).all(sinceMs) as Array<{ account_id: number; first_start: number }>;
  const startByAccount = new Map(starts.map((r) => [Number(r.account_id), Number(r.first_start)]));
  const durations = delivered
    .map((r) => {
      const start = startByAccount.get(Number(r.account_id));
      return start === undefined ? null : Number(r.first_delivered) - start;
    })
    .filter((v): v is number => v !== null && v >= 0)
    .sort((a, b) => a - b);
  const median = durations.length
    ? durations.length % 2
      ? durations[(durations.length - 1) / 2]
      : Math.round((durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2)
    : null;

  return {
    sinceMs,
    events,
    accountsWithDeliveredTask: delivered.length,
    accountsWithSecondTask: delivered.filter((r) => Number(r.n) >= 2).length,
    medianMsToFirstDelivered: median,
  };
}
