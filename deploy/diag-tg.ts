// Диагностика Telegram-бота: состояние кнопки меню и главного Mini App.
// Использует тот же DC4-обход, что и приложение (src/net.ts), иначе api.telegram.org недоступен.
import "../backend/src/net.ts";

const env = await import("node:fs").then((fs) => fs.readFileSync("/opt/neuro-army/backend/.env", "utf8"));
const token = (env.match(/^LEAD_BOT_TOKEN=(.*)$/m)?.[1] ?? "").trim();
if (!token) throw new Error("LEAD_BOT_TOKEN missing");

async function call(method: string, body?: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: (await res.json()) as any };
}

const me = await call("getMe");
console.log("getMe:", me.status, JSON.stringify(me.json.result ?? me.json));
console.log("has_main_web_app:", me.json.result?.has_main_web_app);

const menu = await call("getChatMenuButton");
console.log("menu:", menu.status, JSON.stringify(menu.json.result ?? menu.json));

const base = (process.env.MINIAPP_PUBLIC_URL ?? "https://staff.xn--c1adkgvmp7a.xn--p1ai").replace("staff.чекгорит.рф", "staff.xn--c1adkgvmp7a.xn--p1ai");
const url = base.replace(/\/$/, "") + "/";
const setMenu = await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Пульт", web_app: { url } } });
console.log("setChatMenuButton:", setMenu.status, JSON.stringify(setMenu.json.result ?? setMenu.json), "url:", url);
const menu2 = await call("getChatMenuButton");
console.log("menu now:", menu2.status, JSON.stringify(menu2.json.result ?? menu2.json));
