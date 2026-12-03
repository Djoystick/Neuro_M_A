// CLI диагностики входящих: npm run updates [bot]
// 409 conflict = long-polling активен (всё хорошо).
// ok=true и список — поллинг НЕ идёт, показываем незабранные апдейты.
// ВНИМАНИЕ: НЕ запускать по живому инстансу. Сам вызов getUpdates прерывает
// текущий long-polling и провоцирует 409 + авторестарт у боевых ботов.
// Стабильность живого инстанса проверяем только по dev.log / dev.err.log.
import "../net.ts";
import { loadArmy } from "../config.ts";

const army = loadArmy();
const pick = process.argv[2];
const def = pick ? army.bots.find((b) => b.username.toLowerCase().includes(pick.toLowerCase())) : army.bots[0];
if (!def) {
  console.log("Бот не найден. Доступны:", army.bots.map((b) => b.username).join(", "));
  process.exit(1);
}
const token = process.env[def.token_env];
if (!token) {
  console.log(`Токен ${def.token_env} не задан`);
  process.exit(1);
}
const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?timeout=3`, {
  signal: AbortSignal.timeout(15_000),
});
const d = (await res.json()) as {
  ok: boolean;
  code?: number;
  description?: string;
  result?: Array<{ message?: { text?: string; chat?: { id: number }; message_thread_id?: number; from?: { username?: string } } }>;
};
if (!d.ok) {
  console.log(`${def.username}: ${d.code} ${d.description}`);
  if (d.code === 409) console.log("✅ Это хорошо: long-polling активен, апдейты забирает backend.");
} else {
  console.log(`${def.username}: поллинг НЕ забирает апдейты, висящих: ${d.result?.length ?? 0}`);
  for (const u of d.result ?? []) {
    const m = u.message;
    if (m?.chat) console.log(`  ← @${m.from?.username}: "${m.text}" (chat ${m.chat.id}, thread ${m.message_thread_id ?? "—"})`);
  }
}
