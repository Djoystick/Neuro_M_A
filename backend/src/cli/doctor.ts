// CLI: npm run doctor — одна команда проверки всего проекта.
// Проверяет локально, без сетевых вызовов: конфиги парсятся, обязательные
// переменные .env заданы (только имена, значения не печатаем), БД открывается,
// скиллы читаются, слоты моделей не пустые. Сеть — отдельными командами:
// npm run provider:test и npm run model:health.
import { existsSync } from "node:fs";
import { loadArmy } from "../config.ts";
import { STAFF_CATALOG } from "../staff.ts";
import { loadAccess } from "../access.ts";
import { loadProviders } from "../providers.ts";
import { loadModels, sortedEntries } from "../models/resolver.ts";
import { loadSkill } from "../skills.ts";
import { getDb } from "../db.ts";

let failed = 0;
const ok = (name: string, detail = "") => console.log(`✅ ${name}${detail ? " — " + detail : ""}`);
const fail = (name: string, detail = "") => { failed++; console.log(`❌ ${name}${detail ? " — " + detail : ""}`); };
const check = (name: string, fn: () => string) => { try { ok(name, fn()); } catch (e) { fail(name, (e as Error).message); } };

console.log("Doctor: локальная проверка neuro-army backend\n");

check("config/bots.json", () => { const a = loadArmy(); return `${a.bots.length} ботов, группа ${a.group_id}`; });
check("staff.ts STAFF_CATALOG", () => `${STAFF_CATALOG.length} ролей, paid ${STAFF_CATALOG.filter((r) => r.tier === "paid").length}`);
check("config/access.json", () => { const a = loadAccess(); return `режим ${a.mode}, чатов ${a.allowed_chats.length}, админов ${a.admin_users.length}`; });
check("config/providers.yaml", () => { const p = loadProviders(); return `${p.length} каналов, включено ${p.filter((x) => x.enabled).length}`; });
check("config/models.yaml", () => { const cfg = loadModels(); const parts = Object.keys(cfg.slots).map((s) => `${s}:${sortedEntries(cfg, s).length}`); if (parts.some((p) => p.endsWith(":0"))) throw new Error("есть пустой слот: " + parts.join(", ")); return parts.join(", "); });

check(".env: токены ботов", () => { const a = loadArmy(); const missing = a.bots.map((b) => b.token_env).filter((env) => !process.env[env]); if (missing.length) throw new Error("не заданы: " + missing.join(", ")); return "все токены на месте (значения не показываю)"; });
check(".env: ключи включённых каналов", () => { const missing = loadProviders().filter((p) => p.enabled && !process.env[p.key_env]).map((p) => p.key_env); if (missing.length) throw new Error("не заданы: " + missing.join(", ")); return "ключи на месте"; });

check("SQLite data/app.db", () => { const db = getDb(); const t = db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table'").get() as { c: number }; return `таблиц: ${t.c}`; });
check("skills/*.md", () => { const names = ["seo-audit", "copywriting-brief", "content-strategy"]; const empty = names.filter((n) => loadSkill(n).trim().length < 100); if (empty.length) throw new Error("пустые/отсутствуют: " + empty.join(", ")); return names.join(", "); });

for (const f of ["config/bots.json", "config/access.json", "config/providers.yaml", "config/models.yaml"]) {
  if (!existsSync(f)) fail("файл на месте", f);
}

console.log(failed ? `\nИтог: ❌ провалено проверок: ${failed}` : "\nИтог: ✅ все локальные проверки пройдены. Сеть: npm run provider:test, модели: npm run model:health, тесты: npm test, типы: npm run typecheck");
if (failed) process.exit(1);
