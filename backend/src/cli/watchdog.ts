// Ручной запуск сторожа: проверяет каналы, чинит переименованные модели,
// печатает отчёт. С --send отправляет его владельцу через админ-бота.
import { runWatchdog } from "../watchdog.ts";

const token = process.env.ADMIN_SETTING_BOT ?? process.env.ADMIN_BOT_TOKEN;
const owner = Number(process.env.OWNER_TG_ID ?? 6208918931);
const report = await runWatchdog();
console.log(report.text);
if (process.argv.includes("--send")) {
  if (!token) {
    console.error("ADMIN_SETTING_BOT пуст — отчёт некуда отправить");
    process.exit(1);
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: owner, text: report.text, disable_web_page_preview: true }),
  });
  console.log(res.ok ? "отчёт отправлен" : `telegram ${res.status}: ${(await res.text()).slice(0, 160)}`);
}
