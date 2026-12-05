// Read-only инспекция боевой БД: ключи лимитов, настройки, клиенты, расход.
// Ничего не пишет и не удаляет — только SELECT.
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('data/app.db', { readOnly: true });
function q(label, sql) {
  try {
    const rows = db.prepare(sql).all();
    console.log('== ' + label + ' (' + rows.length + ') ==');
    console.log(JSON.stringify(rows, null, 2));
  } catch (e) {
    console.log('== ' + label + ' ERROR: ' + e.message + ' ==');
  }
}
q('limits', 'SELECT day, key, used FROM limits ORDER BY day DESC, key LIMIT 200');
q('settings', 'SELECT key, value FROM settings');
q('accounts', 'SELECT id, owner_tg_id, name, plan FROM accounts');
q('clients', 'SELECT id, account_id, chat_id, thread_id, name, business, region, site FROM clients ORDER BY id');
q('staff_settings', 'SELECT scope, account_id, client_id, preset_id, enabled_json FROM staff_settings');
q('usage_total', 'SELECT COUNT(*) AS c, COALESCE(SUM(total_tokens),0) AS total FROM usage_log');
q('usage_by_account', 'SELECT account_id, COUNT(*) AS c, COALESCE(SUM(total_tokens),0) AS total FROM usage_log GROUP BY account_id ORDER BY total DESC');
q('usage_test_ids', 'SELECT user_id, account_id, chat_id, thread_id, COUNT(*) AS c, COALESCE(SUM(total_tokens),0) AS total FROM usage_log WHERE thread_id BETWEEN 990500 AND 990510 OR user_id IN (42, 43) OR account_id IN (42, 43) GROUP BY user_id, account_id, chat_id, thread_id');
q('history_test_threads', 'SELECT thread_id, COUNT(*) AS c FROM thread_history WHERE thread_id BETWEEN 990500 AND 990510 GROUP BY thread_id');
q('cache_count', 'SELECT COUNT(*) AS c FROM cache');
