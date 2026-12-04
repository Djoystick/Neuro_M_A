import "../backend/src/net.ts";
const env = await import("node:fs").then((fs) => fs.readFileSync("/opt/neuro-army/backend/.env", "utf8"));
const token = (env.match(/^LEAD_BOT_TOKEN=(.*)$/m)?.[1] ?? "").trim();
const get = async (chat?: number) => {
  const res = await fetch(`https://api.telegram.org/bot${token}/getChatMenuButton`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(chat ? { chat_id: chat } : {}),
  });
  const j = (await res.json()) as any;
  return j.result?.web_app?.url ?? JSON.stringify(j.result);
};
console.log("default:", await get());
console.log("owner chat:", await get(6208918931));
