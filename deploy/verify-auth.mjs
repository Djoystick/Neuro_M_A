// Проверка авторизации пульта на живом инстансе: подписывает initData реальным токеном
// из .env и дергает локальный API. Токен не печатается.
// Запуск из каталога сервиса (иначе БД будет другая):
//   cd /opt/neuro-army/backend && /opt/node24/bin/node ../deploy/verify-auth.mjs
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const env = readFileSync("/opt/neuro-army/backend/.env", "utf8");
const token = (env.match(/^LEAD_BOT_TOKEN=(.*)$/m)?.[1] ?? "").trim();
if (!token) { console.error("LEAD_BOT_TOKEN не найден"); process.exit(1); }

const user = { id: 6208918931, first_name: "Проверка", username: "tri_chasa_nazad" };
const params = new URLSearchParams({
  auth_date: String(Math.floor(Date.now() / 1000)),
  query_id: "AAH-verify",
  user: JSON.stringify(user),
});
const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
const secret = createHmac("sha256", "WebAppData").update(token).digest();
params.set("hash", createHmac("sha256", secret).update(dataCheck).digest("hex"));
const initData = params.toString();

const base = "http://127.0.0.1:8787";
const show = async (label, path, headers = {}) => {
  const r = await fetch(base + path, { headers });
  const body = await r.text();
  console.log(`${label}: HTTP ${r.status} ${body.slice(0, 160)}`);
};

await show("1. initData валиден (мобильный)", "/api/me", { "X-Telegram-Init-Data": initData });
await show("2. без заголовков (десктоп без входа)", "/api/me");
await show("3. мусорная подпись", "/api/me", { "X-Telegram-Init-Data": "auth_date=1&hash=deadbeef" });

// обмен одноразовой ссылки на сессию — как это делает /pult в боте
const mod = await import("/opt/neuro-army/backend/src/miniapp.ts");
const link = mod.issueLoginLink(user);
const code = new URL(link).searchParams.get("token");
const r = await fetch(base + "/api/auth/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: code }) });
const j = await r.json();
console.log(`4. обмен ссылки /pult: HTTP ${r.status}, токен ${j.token ? "выдан" : "нет"}`);
if (j.token) await show("5. запрос по session-токену", "/api/me", { "X-Pult-Token": j.token });
const again = await fetch(base + "/api/auth/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: code }) });
console.log(`6. повторное использование кода: HTTP ${again.status} (ожидается 401)`);