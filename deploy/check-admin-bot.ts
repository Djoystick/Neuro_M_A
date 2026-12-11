// Проверка скрытого админ-бота: getMe и кнопка меню владельца. Токен не печатается.
import "../backend/src/net.ts";

const env = await import("node:fs").then((fs) => fs.readFileSync("/opt/neuro-army/backend/.env", "utf8"));
function envVal(name: string): string {
  const m = env.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`, "m"));
  return (m?.[1] ?? "").trim().replace(/^"|"$/g, "");
}
const token = envVal("ADMIN_SETTING_BOT") || envVal("ADMIN_BOT_TOKEN");
if (!token) {
  console.log("ADMIN_TOKEN: missing");
  process.exit(2);
}
const OWNER_ID = Number(process.env.OWNER_TG_ID ?? 6208918931);
const ADMIN_URL = "https://vercel-frontend-three-sandy.vercel.app/admin";
async function call(method: string, body?: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: (await res.json()) as any };
}
const me = await call("getMe");
console.log("admin getMe:", me.status, me.json.result?.username ?? JSON.stringify(me.json));
const set = await call("setChatMenuButton", { chat_id: OWNER_ID, menu_button: { type: "web_app", text: "Управление", web_app: { url: ADMIN_URL } } });
console.log("admin set owner menu:", set.status, JSON.stringify(set.json.result ?? set.json));
const got = await call("getChatMenuButton", { chat_id: OWNER_ID });
console.log("admin owner menu:", got.status, JSON.stringify(got.json.result ?? got.json));
const def = await call("getChatMenuButton");
console.log("admin default menu:", def.status, JSON.stringify(def.json.result ?? def.json));
