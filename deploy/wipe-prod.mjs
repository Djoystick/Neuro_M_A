import { DatabaseSync } from 'node:sqlite';
const dbPath = process.argv[2] || 'data/app.db';
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys=OFF');
const wipe = ['clients','thread_history','usage_log','task_events','payments','entitlements','staff_settings','onboarding_sessions','login_tokens','cache','limits','start_switches','reminders'];
const before = {};
const after = {};
for (const t of wipe) {
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t);
  if (!exists) { before[t] = 'no table'; after[t] = 'no table'; continue; }
  before[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
  db.prepare(`DELETE FROM ${t}`).run();
}
db.exec('VACUUM');
for (const t of wipe) {
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t);
  if (!exists) continue;
  after[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
}
const kept = {};
for (const t of ['accounts','account_members','group_bindings','user_active_account','settings','user_settings']) {
  kept[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
}
console.log('DB=' + dbPath);
console.log('BEFORE=' + JSON.stringify(before));
console.log('AFTER=' + JSON.stringify(after));
console.log('KEPT=' + JSON.stringify(kept));
console.log('WIPE_DONE');
