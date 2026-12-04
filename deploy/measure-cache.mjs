import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync("/opt/neuro-army/backend/data/app.db", { readOnly: true });
const now = Date.now();
for (const days of [1, 7, 30]) {
  const since = now - days * 86400000;
  const r = db.prepare("SELECT COUNT(*) calls, COALESCE(SUM(cached),0) hits, COALESCE(SUM(total_tokens),0) tokens, MIN(created_at) first, MAX(created_at) last FROM usage_log WHERE created_at>=?").get(since);
  console.log(JSON.stringify({ days, ...r, hit_pct: r.calls ? Math.round(r.hits / r.calls * 1000) / 10 : 0 }));
}
console.log("by slot, 7d");
console.log(JSON.stringify(db.prepare("SELECT slot,COUNT(*) calls,SUM(cached) hits,SUM(total_tokens) tokens FROM usage_log WHERE created_at>=? GROUP BY slot ORDER BY calls DESC").all(now - 7 * 86400000)));
console.log("active cache rows", db.prepare("SELECT COUNT(*) n FROM cache WHERE expires_at>?").get(now).n);
