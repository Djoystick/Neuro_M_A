// Ночные и утренние работы: напоминание об окончании подписки и снимок воронки владельцу.
// В проекте не было ни cron, ни таймеров — подписка истекала молча, KPI не собирались.
// Здесь только два дела, оба идемпотентные: повторный запуск в тот же день ничего не дублирует.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { funnelStats } from "./task-events.ts";
import { getDb } from "./db.ts";
import { listPendingBetaRequests, betaStats, formatBetaReminder, type BetaRequest, type BetaStats } from "./beta-requests.ts";
import { loadWatchdogState } from "./watchdog.ts";

export interface ExpiringRow {
  id: number;
  account_id: number;
  user_id: number;
  kind: string;
  employee_id: string | null;
  expires_at: number;
}

export interface CronState {
  funnelDate?: string;
  reminders?: Record<string, string>;
  betaReminders?: Record<string, string>;
  /** Дата последнего поставленного в очередь бенчмарка (YYYY-MM-DD). */
  qbenchLastRun?: string;
  /** Метка запуска: по ней находится файл отчёта. */
  qbenchLabel?: string;
  /** mtime отчёта, о котором уже сообщили владельцу. */
  qbenchNotified?: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** Еженедельный прогон бенчмарка: раз в неделю, в указанный день и после указанного часа. */
export function shouldRunQbench(now: number, state: CronState, opts: { weekDay?: number; hour?: number } = {}): boolean {
  const weekDay = opts.weekDay ?? 0;
  const hour = opts.hour ?? 3;
  const d = new Date(now);
  if (d.getDay() !== weekDay || d.getHours() < hour) return false;
  return state.qbenchLastRun !== d.toISOString().slice(0, 10);
}

/**
 * Итог бенчмарка по сохранённому отчёту. Провалом считается только явная проверка:
 * «НЕТ» вместо элемента, «ОШИБКА» шага, известные дефекты (обрывки, штампы, лишний шаг).
 */
export function parseBenchSummary(md: string): { total: number; ok: number; bad: Array<{ id: string; reason: string }> } {
  const bad: Array<{ id: string; reason: string }> = [];
  let total = 0;
  for (const block of md.split(/^## /m).slice(1)) {
    const m = /^(B\d+)\./.exec(block);
    if (!m) continue;
    total += 1;
    const checks = /^Проверки: (.*)$/m.exec(block)?.[1] ?? "";
    if (/ОШИБКА|НЕТ|ЕСТЬ \(дефект|обрывки: ЕСТЬ/.test(checks)) bad.push({ id: m[1], reason: checks.slice(0, 160) });
  }
  return { total, ok: total - bad.length, bad };
}

export function loadCronState(path: string): CronState {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as CronState;
  } catch {
    return {};
  }
}

export function saveCronState(path: string, state: CronState): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n", "utf8");
}

/** Подписки, которые истекают в ближайшие `days` дней и ещё не напоминали в этот бакет. */
export function pickExpiryReminders(
  rows: ExpiringRow[],
  state: CronState,
  now: number,
  days = 3,
): Array<{ row: ExpiringRow; daysLeft: number; key: string }> {
  const out: Array<{ row: ExpiringRow; daysLeft: number; key: string }> = [];
  for (const row of rows) {
    if (row.expires_at <= now || row.expires_at > now + days * DAY) continue;
    const daysLeft = Math.max(1, Math.ceil((row.expires_at - now) / DAY));
    const bucket = daysLeft >= 3 ? "3d" : daysLeft === 2 ? "2d" : "1d";
    const key = `${row.id}:${bucket}`;
    if (state.reminders?.[key]) continue;
    out.push({ row, daysLeft, key });
  }
  return out;
}

export function formatExpiryReminder(row: ExpiringRow, daysLeft: number): string {
  const what = row.kind === "team" ? "весь штат" : row.employee_id ?? "сотрудник";
  const when = daysLeft === 1 ? "завтра" : `через ${daysLeft} дн.`;
  return (
    `⏳ Подписка заканчивается ${when}: ${what}.\n` +
    `Чтобы боты не остановились, продлите в пульте → Магазин (Telegram Stars). ` +
    `После окончания доступ сохраняется 3 дня, дальше платные сотрудники отключатся.`
  );
}

/** Заявки, которые ждут решения дольше N часов: напоминаем админу, но не чаще раза в день. */
export function pickBetaReminders(
  rows: BetaRequest[],
  state: CronState,
  now: number,
  hours = 12,
  date = new Date(now).toISOString().slice(0, 10),
): Array<{ request: BetaRequest; hoursLeft: number; key: string }> {
  const out: Array<{ request: BetaRequest; hoursLeft: number; key: string }> = [];
  for (const r of rows) {
    if (r.status !== "pending") continue;
    const ageH = (now - r.created_at) / (60 * 60 * 1000);
    if (ageH < hours) continue;
    const key = `beta:${r.id}:${date}`;
    if (state.betaReminders?.[key]) continue;
    out.push({ request: r, hoursLeft: Math.floor(ageH), key });
  }
  return out;
}

export function formatFunnelMessage(stats: ReturnType<typeof funnelStats>, days: number, date = new Date(), beta?: BetaStats, fixes?: string[]): string {
  const plural = fixes ? (fixes.length === 1 ? "а" : fixes.length < 5 ? "ы" : "") : "";
  const e = stats.events;
  const line = (name: string) => (e[name] ? `${name}: ${e[name].count} соб. / ${e[name].accounts} акк.` : `${name}: —`);
  const med = stats.medianMsToFirstDelivered == null ? null : Math.round(stats.medianMsToFirstDelivered / 1000);
  return [
    `📊 Воронка за ${days} дн. (${date.toISOString().slice(0, 10)})`,
    line("onboarding_start"),
    line("enrich_ok"),
    line("task_started"),
    line("task_completed"),
    line("task_failed"),
    line("task_delivered"),
    med == null ? "медиана до первого результата: —" : `медиана до первого результата: ${med} с`,
    `аккаунтов с результатом: ${stats.accountsWithDeliveredTask ?? 0}, со второй задачей: ${stats.accountsWithSecondTask ?? 0}`,
    ...(beta ? [`Заявки на бету за ${days} дн.: новых ${beta.requests}, ждут решения ${beta.pending}, одобрено ${beta.approved}`] : []),
    ...(fixes && fixes.length ? [`Сторож моделей за сутки: ${fixes.length} автозамен${plural} — ${fixes.slice(0, 3).join("; ")}${fixes.length > 3 ? " …" : ""}`] : []),
  ].join("\n");
}

interface CronOptions {
  token: string;
  ownerId: number;
  statePath?: string;
  dataDir?: string;
  funnelDays?: number;
  hour?: number;
  /** Для тестов: подмена «сейчас» и отправки. */
  now?: () => number;
  send?: (text: string) => Promise<void>;
  loadExpiring?: (now: number, days: number) => ExpiringRow[];
  loadBeta?: () => BetaRequest[];
  getBetaStats?: () => BetaStats;
  /** Еженедельный бенчмарк B1–B9 на сервере (без GitHub Actions). */
  qbench?: {
    enabled?: boolean;
    weekDay?: number;
    hour?: number;
    scriptPath?: string;
    reportPath?: string;
  };
  /** Для тестов: подмена запуска бенчмарка. */
  runQbench?: (label: string) => void;
}

/** Отправка сообщения владельцу через Bot API (без grammy — cron живёт вне хендлеров). */
async function telegramSend(token: string, chatId: number, text: string): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (!res.ok) throw new Error(`telegram ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

/** Активные подписки, истекающие в ближайшие дни: источник для напоминаний. */
export function loadExpiringEntitlements(now: number, days = 3): ExpiringRow[] {
  try {
    return getDb()
      .prepare(
        `SELECT id, account_id, user_id, kind, employee_id, expires_at
           FROM entitlements
          WHERE status = 'active' AND expires_at > ? AND expires_at <= ?
          ORDER BY expires_at ASC`,
      )
      .all(now, now + days * DAY) as ExpiringRow[];
  } catch (e) {
    console.error(`[cron] entitlements: ${(e as Error).message}`);
    return [];
  }
}

/** Запуск бенчмарка в отдельном процессе: изолированная БД, лог рядом с данными. */
function spawnQbench(label: string, qb: NonNullable<CronOptions["qbench"]>): void {
  const script = qb.scriptPath ?? "src/cli/quality-benchmark.ts";
  const db = `data/qbench-${label}.db`;
  const log = `data/qbench-${label}.log`;
  mkdirSync(dirname(db), { recursive: true });
  const fd = openSync(log, "a");
  const child = spawn(process.execPath, ["--env-file=.env", script, label], {
    cwd: process.cwd(),
    env: { ...process.env, APP_DB_PATH: db },
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  child.unref();
}

export function startCronJobs(opts: CronOptions): { stop: () => void; tick: () => Promise<void> } {
  const statePath = opts.statePath ?? "data/cron-state.json";
  const dataDir = opts.dataDir ?? "data";
  const now = opts.now ?? Date.now;
  const send = opts.send ?? ((text: string) => telegramSend(opts.token, opts.ownerId, text));
  const funnelDays = opts.funnelDays ?? 30;
  const hour = opts.hour ?? 9;

  const run = async () => {
    const ts = now();
    const date = new Date(ts).toISOString().slice(0, 10);
    const state = loadCronState(statePath);
    let dirty = false;

    // 1. Напоминания об окончании подписки — раз в сутки на бакет.
    try {
      const rows = opts.loadExpiring?.(ts, 3) ?? loadExpiringEntitlements(ts, 3);
      for (const { row, daysLeft, key } of pickExpiryReminders(rows, state, ts)) {
        await send(formatExpiryReminder(row, daysLeft));
        (state.reminders ??= {})[key] = date;
        dirty = true;
        console.log(`[cron] напоминание: entitlement ${row.id} (${daysLeft} дн.)`);
      }
    } catch (e) {
      console.error(`[cron] напоминания: ${(e as Error).message}`);
    }

    // 1b. Заявки на бету, которые висят больше 12 часов: напоминание админу.
    try {
      const loadBeta = () => {
        try {
          return opts.loadBeta ? opts.loadBeta() : listPendingBetaRequests();
        } catch (e) {
          console.error(`[cron] заявки: ${(e as Error).message}`);
          return [];
        }
      };
      for (const { request, hoursLeft, key } of pickBetaReminders(loadBeta(), state, ts)) {
        await send(formatBetaReminder(request, hoursLeft));
        (state.betaReminders ??= {})[key] = date;
        dirty = true;
        console.log(`[cron] напоминание о заявке ${request.id}`);
      }
    } catch (e) {
      console.error(`[cron] напоминания о заявках: ${(e as Error).message}`);
    }

    // 2. Снимок воронки — раз в день в указанный час, с файлом-архивом.
    if (new Date(ts).getHours() >= hour && state.funnelDate !== date) {
      try {
        const stats = funnelStats(ts - funnelDays * DAY);
        let beta: BetaStats | undefined;
        try { beta = opts.getBetaStats ? opts.getBetaStats() : betaStats(funnelDays, ts); } catch (e) { console.error(`[cron] бета-статистика: ${(e as Error).message}`); }
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(`${dataDir}/funnel-${date}.json`, JSON.stringify({ date, days: funnelDays, ...stats, beta }, null, 2), "utf8");
        let fixes: string[] = [];
        try {
          fixes = (loadWatchdogState(join(dataDir, "watchdog-state.json")).fixes ?? [])
            .filter((f) => ts - f.at < DAY)
            .map((f) => f.text);
        } catch (e) {
          console.error(`[cron] сторож: ${(e as Error).message}`);
        }
        await send(formatFunnelMessage(stats, funnelDays, new Date(ts), beta, fixes));
        state.funnelDate = date;
        dirty = true;
        console.log(`[cron] воронка за ${funnelDays} дн. отправлена владельцу`);
      } catch (e) {
        console.error(`[cron] воронка: ${(e as Error).message}`);
      }
    }

    // 3. Еженедельный бенчмарк B1–B9: ставим в очередь раз в неделю, в отдельном процессе.
    const qb = opts.qbench;
    if (qb?.enabled && shouldRunQbench(ts, state, qb)) {
      const label = `sched-${date}`;
      try {
        const start = opts.runQbench ?? ((l: string) => spawnQbench(l, qb));
        start(label);
        state.qbenchLastRun = date;
        state.qbenchLabel = label;
        dirty = true;
        console.log(`[cron] бенчмарк поставлен в очередь: ${label}`);
      } catch (e) {
        console.error(`[cron] бенчмарк: ${(e as Error).message}`);
      }
    }

    // 4. Готовый отчёт бенчмарка: одна сводка на файл.
    if (qb?.enabled && state.qbenchLabel) {
      const reportPath = qb.reportPath ?? `../testing/qbench-${state.qbenchLabel}.md`;
      try {
        if (existsSync(reportPath)) {
          const mtime = statSync(reportPath).mtimeMs;
          if ((state.qbenchNotified ?? 0) < mtime) {
            const summary = parseBenchSummary(readFileSync(reportPath, "utf8"));
            const text = summary.bad.length
              ? `🧪 Бенчмарк B1–B9: ${summary.ok}/${summary.total}\nПровалились: ${summary.bad.map((b) => b.id).join(", ")}\n\n` +
                summary.bad.map((b) => `• ${b.id}: ${b.reason}`).join("\n")
              : `🧪 Бенчмарк B1–B9: ${summary.ok}/${summary.total} — все задачи прошли.`;
            await send(text);
            state.qbenchNotified = mtime;
            dirty = true;
            console.log(`[cron] бенчмарк: сводка отправлена (${summary.ok}/${summary.total})`);
          }
        }
      } catch (e) {
        console.error(`[cron] отчёт бенчмарка: ${(e as Error).message}`);
      }
    }

    if (dirty) saveCronState(statePath, state);
  };

  // Тики сериализованы: параллельный запуск (старт + тест, или два таймера) не должен
  // прочитать одно состояние дважды и отправить одно и то же сообщение.
  let inflight: Promise<void> | null = null;
  const tick = (): Promise<void> => {
    if (!inflight) inflight = run().finally(() => { inflight = null; });
    return inflight;
  };

  const timer = setInterval(() => void tick(), 60 * 60 * 1000);
  timer.unref?.();
  void tick();
  // tick отдаётся наружу: тесты гоняют время детерминированно, без реальных таймеров.
  return { stop: () => clearInterval(timer), tick };
}
