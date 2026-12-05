// Чистка боевой БД от тестовых тем 990501-990504: только доказанные тестовые записи.
// Бэкап делается до запуска (bash-шаг). Удаляет limits brief:/goal:99050*, clients и thread_history по thread_id 990501-990504.
// Не трогает user:987654321 и ключи t:* - происхождение не доказано, только отчёт.
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('data/app.db');
function count(sql) { return db.prepare(sql).get().c; }
console.log('BEFORE limits_test=' + count("SELECT COUNT(*) AS c FROM limits WHERE key LIKE 'brief:99050%' OR key LIKE 'goal:99050%'"));
console.log('BEFORE clients_test=' + count("SELECT COUNT(*) AS c FROM clients WHERE thread_id BETWEEN 990501 AND 990504"));
console.log('BEFORE history_test=' + count("SELECT COUNT(*) AS c FROM thread_history WHERE thread_id BETWEEN 990501 AND 990504"));
console.log('BEFORE clients_total=' + count("SELECT COUNT(*) AS c FROM clients"));
console.log('CHECK user987=' + JSON.stringify(db.prepare("SELECT day, key, used FROM limits WHERE key='user:987654321' ORDER BY day").all()));
console.log('CHECK t_keys=' + count("SELECT COUNT(*) AS c FROM limits WHERE key LIKE 't:%'"));
console.log('CHECK usage987=' + count("SELECT COUNT(*) AS c FROM usage_log WHERE user_id=987654321"));
db.exec('BEGIN');
const d1 = db.prepare("DELETE FROM limits WHERE key LIKE 'brief:99050%' OR key LIKE 'goal:99050%'").run();
const d2 = db.prepare("DELETE FROM clients WHERE thread_id BETWEEN 990501 AND 990504").run();
const d3 = db.prepare("DELETE FROM thread_history WHERE thread_id BETWEEN 990501 AND 990504").run();
db.exec('COMMIT');
console.log('DELETED limits=' + d1.changes + ' clients=' + d2.changes + ' history=' + d3.changes);
console.log('AFTER limits_test=' + count("SELECT COUNT(*) AS c FROM limits WHERE key LIKE 'brief:99050%' OR key LIKE 'goal:99050%'"));
console.log('AFTER clients_test=' + count("SELECT COUNT(*) AS c FROM clients WHERE thread_id BETWEEN 990501 AND 990504"));
console.log('AFTER history_test=' + count("SELECT COUNT(*) AS c FROM thread_history WHERE thread_id BETWEEN 990501 AND 990504"));
console.log('AFTER clients_total=' + count("SELECT COUNT(*) AS c FROM clients"));
console.log('CLEAN_DONE');
