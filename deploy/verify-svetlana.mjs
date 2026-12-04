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
const dash = await req(928062673, "svetlana", "/api/me/dashboard");
console.log("svetlana me dashboard: " + dash.status + " personal=" + !!dash.json.personal + " models=" + ("models" in dash.json) + " version=" + ("version" in dash.json) + " limits=" + ("limits" in dash.json));
const adminDash = await req(928062673, "svetlana", "/api/admin/dashboard");
console.log("svetlana admin dashboard: " + adminDash.status);
const personal = await req(928062673, "svetlana", "/api/me/settings");
console.log("svetlana personal GET: " + personal.status + " fields=" + Object.keys(personal.json.settings || {}).join(","));
if (me.status !== 200 || me.json.is_owner !== false || admin.status !== 403 || dash.status !== 200 || !dash.json.personal || "models" in dash.json || "version" in dash.json || "limits" in dash.json || adminDash.status !== 403 || personal.status !== 200) process.exitCode = 1;
