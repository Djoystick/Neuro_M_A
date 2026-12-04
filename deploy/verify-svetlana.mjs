// Проверка прав нового админа 928062673 на live: доступ в бету есть, owner-прав нет.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
const env = readFileSync(".env", "utf8");
const token = (env.match(/^LEAD_BOT_TOKEN=(.*)$/m)?.[1] ?? "").trim();
if (!token) throw new Error("LEAD_BOT_TOKEN missing");
const signUser = (id, name) => {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "check-" + id, user: JSON.stringify({ id: id, first_name: name }) });
  const data = [...p.entries()].sort((a, b) => a[0].localeCompare(b[0])).map((kv) => kv[0] + "=" + kv[1]).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  p.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return p.toString();
};
const base = "http://127.0.0.1:8787";
const req = async (id, name, path) => {
  const r = await fetch(base + path, { headers: { "X-Telegram-Init-Data": signUser(id, name) } });
  const j = await r.json();
  return { status: r.status, json: j };
};
const me = await req(928062673, "svetlana", "/api/me");
console.log("svetlana /api/me: " + me.status + " is_owner=" + me.json.is_owner + " scope=" + me.json.scope);
const admin = await req(928062673, "svetlana", "/api/admin/settings");
console.log("svetlana admin GET: " + admin.status);
const dash = await req(928062673, "svetlana", "/api/dashboard");
console.log("svetlana dashboard: " + dash.status + " scope=" + dash.json.scope + " models=" + (dash.json.models ? dash.json.models.length : "?") + " clients=" + (dash.json.clients ? dash.json.clients.length : "?"));
const personal = await req(928062673, "svetlana", "/api/me/settings");
console.log("svetlana personal GET: " + personal.status + " fields=" + Object.keys(personal.json.settings || {}).join(","));
if (me.status !== 200 || me.json.is_owner !== false || admin.status !== 403 || dash.json.scope !== "user" || personal.status !== 200) process.exitCode = 1;
