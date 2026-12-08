// Пересчёт chain_cost по факту usage_log за 30 дней. Только чтение, staff.ts не правит.
// Ограничение: usage_log хранит только slot, не команду. writing — общий для cluster/brief/smm/copywriter,
// research — только analyze. Точный пересчёт по команде невозможен — выдаём верхнюю оценку по слоту.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
const dbPath = process.argv[2] || 'backend/data/app.db';
if (!existsSync(dbPath)) { console.log('no db: ' + dbPath); process.exit(0); }
const db = new DatabaseSync(dbPath);
const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
const rows = db.prepare("SELECT slot, COUNT(*) AS calls, ROUND(AVG(total_tokens)) AS avg_tokens, MAX(total_tokens) AS max_tokens, ROUND(AVG(duration_ms)) AS avg_ms, MAX(duration_ms) AS max_ms FROM usage_log WHERE created_at >= ? GROUP BY slot").all(since);
console.log(JSON.stringify(rows, null, 2));
for (const r of rows) {
  const tok = Math.ceil((r.max_tokens * 1.1) / 500) * 500;
  const sec = Math.max(30, Math.ceil((r.max_ms || 60000) / 1000));
  console.log(r.slot + ': calls=' + r.calls + ' avg_tokens=' + r.avg_tokens + ' max_tokens=' + r.max_tokens + ' avg_ms=' + r.avg_ms + ' max_ms=' + r.max_ms + ' -> suggested tokens=' + tok + ' seconds~' + sec);
}
console.log('note: writing slot covers cluster/brief/smm/copywriter — split needs command in usage_log');
