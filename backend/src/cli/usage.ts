// CLI: npm run usage -- --days 7
// Отчёт по usage_log (A3): расход токенов по слотам и моделям, кэш-хиты, итоги.
// Денег здесь не считаем выдуманных: в models.yaml нет цен за 1k, поэтому COGS = токены;
// как только появятся тарифы провайдеров — добавим колонку стоимости по max_cost_per_1k.
import { getDb } from "../db.ts";

const args = process.argv.slice(2);
const daysIdx = args.indexOf("--days");
const days = daysIdx >= 0 ? Math.max(1, Number(args[daysIdx + 1] ?? 7) || 7) : 7;
const since = Date.now() - days * 24 * 60 * 60 * 1000;

const db = getDb();

const rows = db.prepare(`
  SELECT slot, model,
         COUNT(*) AS calls,
         SUM(prompt_tokens) AS prompt,
         SUM(completion_tokens) AS completion,
         SUM(total_tokens) AS total,
         SUM(cached) AS cache_hits
  FROM usage_log
  WHERE created_at >= ?
  GROUP BY slot, model
  ORDER BY total DESC, calls DESC
`).all(since) as Array<{ slot: string; model: string; calls: number; prompt: number; completion: number; total: number; cache_hits: number }>;

const totals = db.prepare(`
  SELECT COUNT(*) AS calls,
         COALESCE(SUM(prompt_tokens), 0) AS prompt,
         COALESCE(SUM(completion_tokens), 0) AS completion,
         COALESCE(SUM(total_tokens), 0) AS total,
         COALESCE(SUM(cached), 0) AS cache_hits
  FROM usage_log
  WHERE created_at >= ?
`).get(since) as { calls: number; prompt: number; completion: number; total: number; cache_hits: number };

const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU");

console.log(`Расход LLM за последние ${days} дн. (usage_log)`);
console.log("");
if (rows.length === 0) {
  console.log("Данных пока нет: usage_log пуст за этот период. Прогони любую команду бота и повтори.");
} else {
  console.log("Слот | Модель | Вызовов | Prompt | Completion | Total | Кэш-хиты");
  console.log("--- | --- | ---: | ---: | ---: | ---: | ---:");
  for (const r of rows) {
    console.log(`${r.slot} | ${r.model} | ${fmt(r.calls)} | ${fmt(r.prompt ?? 0)} | ${fmt(r.completion ?? 0)} | ${fmt(r.total ?? 0)} | ${fmt(r.cache_hits ?? 0)}`);
  }
  console.log("");
  const cacheShare = totals.calls > 0 ? Math.round(((totals.cache_hits ?? 0) / totals.calls) * 100) : 0;
  console.log(`Итого: вызовов ${fmt(totals.calls)}, prompt ${fmt(totals.prompt)}, completion ${fmt(totals.completion)}, total ${fmt(totals.total)} токенов.`);
  console.log(`Кэш-хиты: ${fmt(totals.cache_hits ?? 0)} из ${fmt(totals.calls)} вызовов (${cacheShare}%) — это вызовы, не ушедшие к провайдеру.`);
  console.log(`Средний вызов: ${totals.calls > 0 ? fmt((totals.total ?? 0) / totals.calls) : 0} токенов.`);
}
