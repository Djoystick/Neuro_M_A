// Диагностика окна истории темы в БД бенчмарка: какие сообщения видел /write и есть ли в них цена и телефон.
// Запуск: ssh ... 'cd /opt/neuro-army/backend && /opt/node24/bin/node --input-type=module -' < deploy/diag-history.mjs
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.env.QDB ?? "data/qbench-092a.db");
const rows = db.prepare("SELECT id, role, length(text) AS len, substr(text, 1, 70) AS head, instr(text, '2 500') > 0 AS price, instr(text, '299-31-30') > 0 AS phone FROM thread_history ORDER BY id").all();
for (const r of rows) console.log(JSON.stringify(r));
console.log("всего сообщений:", rows.length, "| последние 8 — окно /write");
