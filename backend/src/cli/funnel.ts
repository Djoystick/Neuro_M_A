// Воронка онбординга и задач по task_events (0.12.7).
// Запуск из backend/: npm run funnel -- --days 30 [--json]
import { funnelStats } from "../task-events.ts";

const args = process.argv.slice(2);
const daysArg = args.indexOf("--days");
const days = daysArg >= 0 ? Math.max(1, Number(args[daysArg + 1]) || 30) : 30;
const asJson = args.includes("--json");
const sinceMs = Date.now() - days * 24 * 60 * 60 * 1000;
const stats = funnelStats(sinceMs);

if (asJson) {
  console.log(JSON.stringify({ days, ...stats }, null, 2));
} else {
  const order = [
    "onboarding_start",
    "enrich_ok",
    "enrich_fail",
    "onboarding_redo",
    "onboarding_confirmed",
    "task_selected",
    "task_confirmed",
    "task_corrected",
    "task_started",
    "task_step",
    "task_completed",
    "task_failed",
    "task_delivered",
    "trial_started",
    "trial_rejected",
  ];
  console.log(`Воронка за ${days} дн. (с ${new Date(sinceMs).toISOString()})`);
  for (const event of order) {
    const row = stats.events[event];
    if (!row) continue;
    console.log(`${event}: событий ${row.count}, аккаунтов ${row.accounts}, пользователей ${row.users}`);
  }
  for (const [event, row] of Object.entries(stats.events)) {
    if (order.includes(event)) continue;
    console.log(`${event}: событий ${row.count}, аккаунтов ${row.accounts}, пользователей ${row.users}`);
  }
  console.log(`Аккаунтов с доставленной задачей: ${stats.accountsWithDeliveredTask}`);
  console.log(`Аккаунтов со второй задачей: ${stats.accountsWithSecondTask}`);
  console.log(
    stats.medianMsToFirstDelivered === null
      ? "Медиана до первого результата: нет данных"
      : `Медиана до первого результата: ${Math.round(stats.medianMsToFirstDelivered / 1000)} с`,
  );
}
