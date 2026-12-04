// Проверка разделения ролей на live: владелец видит /api/admin, обычный Telegram ID — нет.
// Секреты читаются из .env и не печатаются. Запуск на VDS из backend/.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
const env = readFileSync(".env", "utf8");
const token = (env.match(/^LEAD_BOT_TOKEN=(.*)$/m)?.[1] ?? "").trim();
if (!token) throw new Error("LEAD_BOT_TOKEN missing");
const signUser = (id, name) => {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now()/1000)), query_id: `role-${id}`, user: JSON.stringify({ id, first_name: name }) });
  const data = [...p.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  p.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return p.toString();
};
const base="http://127.0.0.1:8787";
const req=async (id,name,path,method="GET",body)=>{
  const r=await fetch(base+path,{method,headers:{"X-Telegram-Init-Data":signUser(id,name),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const j=await r.json(); return {status:r.status,json:j};
};
const owner=await req(6208918931,"owner","/api/admin/settings");
console.log(`owner admin GET: ${owner.status} role=${owner.json.meta?.is_owner}`);
const user=await req(555000111,"regular","/api/admin/settings");
console.log(`regular admin GET: ${user.status}`);
const personal=await req(555000111,"regular","/api/me/settings");
console.log(`regular personal GET: ${personal.status} fields=${Object.keys(personal.json.settings??{}).join(",")}`);
const dashboard=await req(555000111,"regular","/api/me/dashboard");
console.log(`regular me dashboard: ${dashboard.status} personal=${!!dashboard.json.personal} models=${"models" in dashboard.json} version=${"version" in dashboard.json} limits=${"limits" in dashboard.json}`);
const adminDashUser=await req(555000111,"regular","/api/admin/dashboard");
console.log(`regular admin dashboard: ${adminDashUser.status}`);
const adminDashStaff=await req(928062673,"staff-admin","/api/admin/dashboard");
console.log(`staff admin dashboard: ${adminDashStaff.status}`);
const adminDashOwner=await req(6208918931,"owner","/api/admin/dashboard");
console.log(`owner admin dashboard: ${adminDashOwner.status} models=${adminDashOwner.json.models?.length}`);
const forged=await req(555000111,"regular","/api/me/settings","PUT",{appearance:"dark",global_daily_limit:1,admin_users:[555000111]});
console.log(`regular forged personal PUT: ${forged.status} (${forged.json.detail??"ok"})`);
if (owner.status!==200 || user.status!==403 || personal.status!==200 || dashboard.status!==200 || !dashboard.json.personal || "models" in dashboard.json || "version" in dashboard.json || "limits" in dashboard.json || adminDashUser.status!==403 || adminDashStaff.status!==403 || adminDashOwner.status!==200 || forged.status!==400) process.exitCode=1;
