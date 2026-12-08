// Напоминание за 3 дня до конца подписки. Без --send только список, с --send отправляет через Тимлида.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
const dbPath = process.env.APP_DB_PATH || 'data/app.db';
if (!existsSync(dbPath)) { console.log('no db: ' + dbPath); process.exit(0); }
const db = new DatabaseSync(dbPath);
db.exec("CREATE TABLE IF NOT EXISTS reminders (account_id INTEGER NOT NULL, entitlement_id INTEGER NOT NULL, kind TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (account_id, entitlement_id, kind))");
const now = Date.now();
const from = now + 2 * 24 * 60 * 60 * 1000;
const to = now + 4 * 24 * 60 * 60 * 1000;
const rows = db.prepare("SELECT e.* FROM entitlements e LEFT JOIN reminders r ON r.entitlement_id = e.id AND r.kind = '3d' WHERE e.status = 'active' AND e.expires_at BETWEEN ? AND ? AND r.entitlement_id IS NULL").all(from, to);
console.log('to remind: ' + rows.length);
for (const r of rows) console.log(r.account_id + ' ' + r.kind + ' ' + new Date(r.expires_at).toLocaleDateString('ru-RU'));
if (process.argv.includes('--send') && rows.length) {
  const token = process.env.LEAD_BOT_TOKEN || '';
  if (!token) { console.error('LEAD_BOT_TOKEN не задан'); process.exit(1); }
  for (const r of rows) {
    const text = 'Подписка заканчивается через 3 дня: ' + new Date(r.expires_at).toLocaleDateString('ru-RU') + '. Продлить можно в пульте: Магазин.';
    await fetch('https://api.telegram.org/bot' + token + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: r.user_id, text }) });
    db.prepare('INSERT OR IGNORE INTO reminders (account_id, entitlement_id, kind, sent_at) VALUES (?, ?, ?, ?)').run(r.account_id, r.id, '3d', Date.now());
  }
  console.log('sent: ' + rows.length);
}
