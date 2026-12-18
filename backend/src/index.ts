// Точка входа «нейро-армии»: поднимаем long-polling на каждый токен.
// Без токена бот пропускается с предупреждением — процесс не падает.
import "./net.ts"; // прокси-диспетчер должен встать до любого fetch
import { loadArmy } from "./config.ts";
import { createBot } from "./bot.ts";
import { createAdminBot } from "./admin-bot.ts";
import { probeTelegram } from "./net.ts";
import { startMiniAppServer } from "./miniapp.ts";
import { startCronJobs } from "./cron.ts";
import { startWatchdog } from "./watchdog.ts";
import { startModelChecks } from "./models/checks.ts";
import { ownerId } from "./access.ts";

const army = loadArmy();
startMiniAppServer(); // Mini App v1: пульт на :8787, рядом с long-polling, процесс один
console.log(`[army] Группа агентства: ${army.group_id}`);
console.log(`[army] Ботов в конфиге: ${army.bots.length}`);

const firstToken = process.env[army.bots[0]?.token_env ?? ""];
if (firstToken) console.log(`[net] ${await probeTelegram(firstToken)}`);


if (!process.env.LLM_API_KEY) {
  console.warn(
    "[army] ⚠️ LLM_API_KEY пуст — команды /brief, /analyze, /cluster вернут ошибку LLM. " +
      "Возьми ключ на platform.deepseek.com и впиши в backend/.env",
  );
}

let started = 0;
const supervisor = (def: (typeof army.bots)[number], token: string) => {
  const bot = createBot(def, token);
  bot
    .start({
      onStart: () => console.log(`[army] ${def.username} запущен (long-polling, роль: ${def.role})`),
      drop_pending_updates: true,
    })
    .catch((e: Error) => {
      console.error(`[army] ${def.username}: поллинг остановился (${e.message}) — авторестарт через 10 с`);
      setTimeout(() => supervisor(def, token), 10_000);
    });
};
for (const def of army.bots) {
  const token = process.env[def.token_env];
  if (!token) {
    console.warn(`[army] ${def.username} (${def.id}) НЕ запущен: переменная ${def.token_env} пуста в .env`);
    continue;
  }
  supervisor(def, token);
  started++;
}

// Cron: напоминания, воронка и заявки на бету — владельцу в личку через админ-бота.
const adminToken = process.env.ADMIN_SETTING_BOT ?? process.env.ADMIN_BOT_TOKEN;
const cronToken = adminToken ?? firstToken;
if (cronToken) {
  startCronJobs({
    token: cronToken,
    ownerId: ownerId(),
    qbench: {
      enabled: process.env.QBENCH_SCHEDULE !== "off",
      weekDay: Number(process.env.QBENCH_WEEKDAY ?? 0),
      hour: Number(process.env.QBENCH_HOUR ?? 3),
    },
  });
  console.log("[cron] напоминания о подписке, воронка и недельный бенчмарк включены (проверка каждый час)");
}

if (started === 0) {
  console.warn("[army] Ни одного токена — боты не запущены. Скопируй .env.example → .env и вставь токены из @BotFather.");
} else {
  console.log(`[army] Активно ботов: ${started}. Ctrl+C — остановить.`);
}

if (adminToken) {
  const adminBot = createAdminBot(adminToken);
  adminBot.start({ drop_pending_updates: true, onStart: () => console.log("[army] Скрытый админ-бот запущен (только владелец, личка)") }).catch((e: Error) => console.error(`[army] Админ-бот остановился: ${e.message}`));
  // Сторож каналов и моделей: отчёт каждые 30 минут в админ-бот, сам чинит переименования.
  startWatchdog({ token: adminToken, ownerId: ownerId() });
  console.log("[watchdog] каналы и модели: проверка каждые 30 мин, пишет только при сбое");
  startModelChecks();
  console.log("[checks] доступность пула: L1 каждые 30 мин, L2 раз в 6 ч, тихо (только в админку)");
} else {
  console.warn("[army] Скрытый админ-бот НЕ запущен: ADMIN_SETTING_BOT пуст в .env — впиши токен @AdmnSet_Bot");
}
