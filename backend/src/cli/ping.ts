// CLI «ping»: каждый бот с токеном пишет в группу «я на связи».
// Использует DC4-резолв из net.ts. npm run ping
import "../net.ts";
import { loadArmy } from "../config.ts";

const army = loadArmy();
for (const def of army.bots) {
  const token = process.env[def.token_env];
  if (!token) {
    console.log(`⏭️ ${def.username}: токен не задан (${def.token_env})`);
    continue;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: army.group_id,
        text: `✅ ${def.username} на связи — backend нейро-армии работает.`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const d = (await res.json()) as { ok?: boolean; description?: string };
    console.log(d.ok ? `📨 ${def.username}: доставлено` : `❌ ${def.username}: ${d.description}`);
  } catch (e) {
    console.log(`❌ ${def.username}: ${(e as Error).message}`);
  }
}
