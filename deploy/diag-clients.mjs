// Read-only диагностика досье клиентов: список строк и история тем.
// Запуск на проде: cd /opt/neuro-army/backend && /opt/node24/bin/node ../deploy/diag-clients.mjs
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(process.env.APP_DB_PATH ?? 'data/app.db', { readOnly: true });
const rows = db.prepare('SELECT thread_id, name, business, region, tone, updated_at FROM clients ORDER BY thread_id').all();
console.log('clients:', rows.length);
for (const r of rows) console.log(r.thread_id, '|', r.name, '|', r.business, '|', r.region, '|', r.tone, '|', r.updated_at);
const hist = db.prepare('SELECT thread_id, COUNT(*) AS n FROM thread_history GROUP BY thread_id ORDER BY thread_id').all();
console.log('history threads:', hist.map((h) => h.thread_id + ':' + h.n).join(', '));
const dup = db.prepare('SELECT name, business, region, COUNT(*) AS n FROM clients GROUP BY name, business, region HAVING n > 1').all();
console.log('duplicates:', JSON.stringify(dup));
