// Возврат кнопки меню на чистый URL и проверка применения (с повтором и задержкой).
import "../backend/src/net.ts";

const env = await import("node:fs").then((fs) => fs.readFileSync("/opt/neuro-army/backend/.env", "utf8"));
const token = (env.match(/^LEAD_BOT_TOKEN=(.*)$/m)?.[1] ?? "").trim();
const base = (process.env.MINIAPP_PUBLIC_URL ?? "https://staff.xn--c1adkgvmp7a.xn--p1ai").replace("staff.чекгорит.рф", "staff.xn--c1adkgvmp7a.xn--p1ai").replace(/\/$/, "");
const clean = base + "/";

async function call(method: string, body?: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: (await res.json()) as any };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log("target:", clean);
for (let i = 1; i <= 3; i++) {
  const set = await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Пульт", web_app: { url: clean } } });
  console.log(`set #${i}:`, set.status, JSON.stringify(set.json.result ?? set.json));
  await sleep(2000);
  const got = await call("getChatMenuButton");
  const url = got.json.result?.web_app?.url ?? null;
  console.log(`get #${i}:`, url);
  if (url === clean) { console.log("OK: кнопка меню указывает на чистый URL"); break; }
}

const ownerChat = await call("setChatMenuButton", { chat_id: 6208918931, menu_button: { type: "web_app", text: "Пульт", web_app: { url: clean } } });
console.log("set for owner chat:", ownerChat.status, JSON.stringify(ownerChat.json.result ?? ownerChat.json));
await sleep(2000);
const gotOwner = await call("getChatMenuButton", { chat_id: 6208918931 });
console.log("get for owner chat:", gotOwner.json.result?.web_app?.url ?? null);
